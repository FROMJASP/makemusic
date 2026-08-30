"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Song } from "@/db/schema";
import { Key as MusicKey } from "@/lib/theory";
import {
  SongData,
  bars as makeBars,
  emptySong,
  totalBars,
  sectionOffset,
  flatBars,
  tracksOf,
  TrackSpec,
} from "@/lib/song";
import { checkAll, Constraint } from "@/lib/constraints";
import { useT } from "@/i18n/client";
import { KEY_CHOICES, Key, Mode, transposeChord } from "@/lib/theory";
import { ChordPalette } from "./ChordPalette";
import { KeyShapes } from "./KeyShapes";
import { SpiritLive } from "./SpiritStage";
import { SpiritSpec } from "@/content/keys";
import Link from "next/link";
import { upsertSong, deleteSong } from "@/app/actions";
import { playBars, Transport } from "@/lib/audio";
import { useRecorder, Recording } from "@/lib/useRecorder";
import { TrackHeader } from "./TrackHeader";
import { TransportBar } from "./TransportBar";
import { Arranger, BAR_W } from "./Arranger";
import { CompTransport, forgetTake, playComp, slicesFrom } from "@/lib/comp";
import { keepStorage, putTake, removeTake as removeLocalTake } from "@/lib/takeStore";
import { Take } from "@/db/schema";

/** Een lege schets slaan we niet op, anders vervuilt elk bezoek de lijst. */
function isBlank(title: string, data: SongData): boolean {
  const hasChord = data.sections.some((s) => s.bars.some((b) => b.chord.trim()));
  return !hasChord && !title.trim();
}

// Alleen kale data naar de client: de quest zelf bevat een functie en die kan
// een servercomponent niet doorgeven.
export interface QuestInfo {
  title: string;
  brief: string;
  backHref: string;
  changeHref: string;
}

export interface Companion {
  id: string;
  name: string;
  epithet: string;
  keyLabel: string;
  spec: SpiritSpec;
}

export interface EarlierPiece {
  id: string;
  title: string;
  done: number;
  total: number;
}

/**
 * De werkplek. Drie zones zoals het toonsoortenscherm: links wat er gevraagd
 * wordt en met wie, in het midden je stuk, rechts de akkoorden om te pakken.
 * Alles wat je nodig hebt staat naast elkaar in plaats van onder elkaar.
 */
export function SongEditor({
  song,
  challengeId,
  constraints,
  keys,
  quest,
  companions,
  earlier,
  takes: initialTakes,
}: {
  song: Song | null;
  challengeId: string;
  constraints: Constraint[];
  keys: MusicKey[];
  quest: QuestInfo;
  companions: Companion[];
  earlier: EarlierPiece[];
  takes: Take[];
}) {
  const router = useRouter();
  const { t } = useT();
  const [songId, setSongId] = useState<string | null>(song?.id ?? null);
  /**
   * De opnames van dit stuk. Het questscherm kent nog geen stuk en geeft dus
   * een lege lijst mee; zonder deze eigen lijst zag je je opname nooit terug.
   */
  const [takes, setTakes] = useState<Take[]>(initialTakes);

  const refreshTakes = useCallback(async (id: string | null) => {
    if (!id) {
      setTakes([]);
      return;
    }
    const res = await fetch(`/api/takes?songId=${id}`);
    if (res.ok) setTakes(await res.json());
  }, []);
  const [title, setTitle] = useState(song?.title ?? "");
  const [data, setData] = useState<SongData>(
    song?.data ?? { ...emptySong(keys[0], { verse: t.verse, chorus: t.chorus }), questKeys: keys },
  );
  const [saved, setSaved] = useState(true);
  const [, startTransition] = useTransition();
  const first = useRef(true);

  // Autosave: dit is een schetsboek, geen formulier. Niemand wil hier op opslaan drukken.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!songId && isBlank(title, data)) return;

    setSaved(false);
    const timer = setTimeout(() => {
      startTransition(async () => {
        const id = await upsertSong(songId, challengeId, title.trim() || t.untitled, data);
        if (!songId) {
          setSongId(id);
          router.refresh();
        }
        setSaved(true);
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [title, data, songId, challengeId, router]);

  function startFresh() {
    setSongId(null);
    setTitle("");
    setData({ ...emptySong(keys[0], { verse: t.verse, chorus: t.chorus }), questKeys: keys });
    setSaved(true);
    first.current = true;
  }

  const results = useMemo(() => checkAll(constraints, data, t), [constraints, data, t]);
  const doneCount = results.filter((r) => r.satisfied).length;

  // Afspelen: welke maat klinkt er, geteld over alle delen heen.
  const [playingAt, setPlayingAt] = useState<number | null>(null);
  const transport = useRef<Transport | null>(null);
  const compTransport = useRef<CompTransport | null>(null);
  const comp = data.comp ?? {};
  const [metronome, setMetronome] = useState(true);
  const [chordsAlong, setChordsAlong] = useState(true);
  /** Vier tellen vooraf. Soms wil je gewoon meteen beginnen. */
  const [countIn, setCountIn] = useState(true);
  const bpm = data.bpm ?? 92;
  const total = totalBars(data);

  // De lus. Maten verdwijnen soms onder je handen weg, dus knijp het bereik
  // altijd terug in wat er nu echt staat.
  const loop = useMemo(() => {
    if (!data.loop || total === 0) return null;
    const from = Math.max(0, Math.min(data.loop.from, total - 1));
    const to = Math.max(from, Math.min(data.loop.to, total - 1));
    return { from, to };
  }, [data.loop, total]);

  useEffect(
    () => () => {
      transport.current?.stop();
      compTransport.current?.stop();
    },
    [],
  );

  /** Welk deel je hebt aangeklikt; daar hoort de tekst onder de baan bij. */
  const [selected, setSelected] = useState(0);
  const section = data.sections[Math.min(selected, data.sections.length - 1)];

  const playhead = useRef<HTMLDivElement>(null);
  /** Per spoor het blok dat meegroeit terwijl je opneemt. */
  const recordRegion = useRef(new Map<string, HTMLDivElement | null>());
  /** Per spoor het doek waarop de golfvorm meeloopt tijdens het opnemen. */
  const recordCanvas = useRef(new Map<string, HTMLCanvasElement | null>());
  const scroller = useRef<HTMLDivElement>(null);
  /** Waar de lopende weergave begon, in maten. */
  const fromBar = useRef(0);
  const liveBuf = useRef<Float32Array<ArrayBuffer> | null>(null);

  /**
   * De playhead verzetten. Dit loopt op elk beeld, dus het gaat rechtstreeks
   * naar de opmaak en niet via de staat; anders hertekent de hele werkplek.
   */
  function moveHead(bars: number | null) {
    const el = playhead.current;
    if (!el) return;
    if (bars === null) {
      el.style.display = "none";
      for (const region of recordRegion.current.values()) {
        if (region) region.style.width = "0px";
      }
      return;
    }
    const at = fromBar.current + Math.max(0, bars);
    el.style.display = "block";
    el.style.transform = `translateX(${at * BAR_W}px)`;
    el.style.opacity = bars < 0 ? "0.4" : "1";

    for (const region of recordRegion.current.values()) {
      if (!region) continue;
      region.style.left = `${fromBar.current * BAR_W}px`;
      region.style.width = `${Math.max(0, bars) * BAR_W}px`;
    }
    if (bars >= 0) drawLive(at);

    // De playhead in beeld houden, zoals elke studio-app doet.
    const box = scroller.current;
    if (box) {
      const x = at * BAR_W;
      if (x < box.scrollLeft + BAR_W || x > box.scrollLeft + box.clientWidth - BAR_W) {
        box.scrollLeft = Math.max(0, x - box.clientWidth / 3);
      }
    }
  }

  /**
   * De golfvorm meeschrijven terwijl je opneemt, op de plek waar de playhead
   * staat. Het doek beslaat de hele tijdbalk, dus wat je tekent ligt meteen op
   * de maat waar je speelde.
   */
  function drawLive(atBar: number) {
    for (const track of armedRef.current) {
      const canvas = recordCanvas.current.get(track.id);
      const node = rec.analyserFor(track.channel);
      if (!canvas || !node) continue;
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) continue;

      if (!liveBuf.current || liveBuf.current.length !== node.fftSize) {
        liveBuf.current = new Float32Array(node.fftSize);
      }
      node.getFloatTimeDomainData(liveBuf.current);
      let peak = 0;
      for (const v of liveBuf.current) peak = Math.max(peak, Math.abs(v));

      const h = canvas.height;
      const x = Math.round(atBar * BAR_W);
      const half = (peak * h) / 2;
      ctx2d.fillStyle = "#b9603f";
      // Altijd een haartje, anders is een stil stuk helemaal onzichtbaar.
      ctx2d.fillRect(x, h / 2 - half, 2, Math.max(1, half * 2));
    }
  }

  function setLoop(range: { from: number; to: number } | null) {
    update((d) => void (d.loop = range));
  }

  // Opnemen loopt mee met het afspelen: je hoort je akkoorden en de klik terwijl
  // je speelt, en de opname begint op hetzelfde moment.
  const rec = useRecorder();
  const [recording, setRecording] = useState(false);
  const tracks = tracksOf(data);
  /** Welke sporen je nu meeluistert. Bewust niet in het stuk: zie song.ts. */
  const [monitoring, setMonitoring] = useState<ReadonlySet<string>>(new Set());

  function toggleMonitor(id: string) {
    setMonitoring((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function updateTrack(id: string, fn: (track: TrackSpec) => void) {
    update((d) => {
      d.tracks = tracksOf(d).map((track) => {
        if (track.id !== id) return track;
        const copy = { ...track };
        fn(copy);
        return copy;
      });
    });
  }
  const songIdRef = useRef(songId);
  useEffect(() => {
    songIdRef.current = songId;
  }, [songId]);
  /** Wat er misging bij het starten; anders staat er niets. */
  const [notice, setNotice] = useState<string | null>(null);
  /** De ronde die nu loopt. Min één betekent: we tellen nog af. */
  const lapRef = useRef(-1);
  const rangeRef = useRef({ from: 0, count: 0 });
  const takeNoRef = useRef(0);
  const loopingRef = useRef(false);
  /** Welke sporen er nu lopen; het knippen per ronde heeft dat lijstje nodig. */
  const armedRef = useRef<{ id: string; channel: number; stereo: boolean }[]>([]);

  /** Alle sporen die meegaan als je op opnemen drukt. */
  const armed = tracks.filter((track) => track.armed);

  // Zodra een spoor scherpstaat gaat de ingang open, zodat je meteen ziet of er
  // iets binnenkomt. Geen aparte verbind-knop dus. Eén poging per samenstelling
  // van scherpe sporen: lukt het niet, dan blijven we het niet proberen.
  const armedKey = armed.map((track) => `${track.id}:${track.channel}`).join(",");
  const tried = useRef("");
  const connect = rec.connect;
  useEffect(() => {
    if (!armedKey || tried.current === armedKey) return;
    tried.current = armedKey;
    void connect();
  }, [armedKey, connect]);

  // De versterking per spoor doorgeven, ook als het kanaal er nog niet is.
  const gainKey = tracks.map((track) => `${track.channel}:${track.gainDb ?? 0}`).join(",");
  const setGain = rec.setGain;
  useEffect(() => {
    for (const pair of gainKey.split(",")) {
      const [channel, db] = pair.split(":");
      setGain(Number(channel), Number(db));
    }
  }, [gainKey, setGain]);

  // Meeluisteren volgt wat er per spoor aanstaat. Dit begint elke sessie uit.
  const monitorKey = tracks
    .map((track) => `${track.channel}:${monitoring.has(track.id) ? 1 : 0}`)
    .join(",");
  const setMonitor = rec.setMonitor;
  const inputOpen = rec.open;
  useEffect(() => {
    for (const pair of monitorKey.split(",")) {
      const [channel, on] = pair.split(":");
      setMonitor(Number(channel), on === "1");
    }
  }, [monitorKey, inputOpen, setMonitor]);

  async function uploadTakes(results: Map<string, Recording>, round: number) {
    const id = songIdRef.current;
    if (!id) return;
    const inLoop = loopingRef.current;
    takeNoRef.current += 1;
    const number = takeNoRef.current;

    // Hoeveel maten je echt gespeeld hebt. Zonder dit krijgt elke opname de
    // lengte van het hele stuk en ligt er een blok van acht maten waar je er
    // twee speelde.
    const perBar = (4 * 60) / bpm;
    const played = Math.max(
      1,
      Math.min(
        rangeRef.current.count,
        Math.round([...results.values()][0].ms / 1000 / perBar) || 1,
      ),
    );

    const latency = rec.roundTripMs();
    const fresh: Take[] = [];
    await Promise.all(
      [...results.entries()].map(async ([trackId, result]) => {
        // Alleen de gegevens gaan naar de server; het geluid blijft hier staan.
        const form = new FormData();
        form.set("songId", id);
        form.set("trackId", trackId);
        form.set("name", inLoop ? t.takeLapName(number, round) : t.takeName(number));
        form.set("durationMs", String(Math.round(result.ms)));
        form.set("startBar", String(rangeRef.current.from));
        form.set("barCount", String(played));
        form.set("bpm", String(bpm));
        form.set("lap", String(inLoop ? round : 0));
        form.set("mime", result.blob.type || "audio/webm");
        // Wat je speelde staat de hele rondgang later in het bestand dan de maat
        // waar we hem neerleggen. Dat schuiven we er meteen af, anders lijkt het
        // of je te laat speelde terwijl je strak op de klik zat.
        form.set("offsetMs", String(latency));
        const res = await fetch("/api/takes", { method: "POST", body: form });
        if (!res.ok) return;
        const row: Take = await res.json();
        await putTake(row.id, result.blob);
        fresh.push(row);
      }),
    );

    // Wat je net opnam is wat je wil horen. Een opname die je eerst per maat
    // moet aanklikken voordat afspelen iets doet is een valstrik; kiezen is er
    // voor als er meerdere rondes over dezelfde maten liggen.
    update((d) => {
      const next = { ...(d.comp ?? {}) };
      for (const row of fresh) {
        for (let bar = row.startBar; bar < row.startBar + row.barCount; bar++) {
          next[String(bar)] = row.id;
        }
      }
      d.comp = next;
    });
    await refreshTakes(id);
  }

  /**
   * Bij elke ronde knippen we alle lopende opnames door. De eerste knip gooit
   * het aftellen weg; daarna levert elke knip de ronde op die net klaar is.
   */
  async function onLap(lap: number) {
    const previous = await rec.cut(armedRef.current);
    const finishing = lapRef.current;
    lapRef.current = lap;
    if (finishing < 0 || !previous.size) return;
    await uploadTakes(previous, finishing + 1);
  }

  async function startRecording() {
    setNotice(null);
    // Staat er niets scherp, dan stellen we het eerste spoor voor je scherp.
    // Een opnameknop die niets doet is geen manier om dit uit te leggen.
    const going = armed.length ? armed : tracks.slice(0, 1);
    if (!going.length) return;
    if (!armed.length) {
      update((d) => {
        d.tracks = tracksOf(d).map((track, i) => (i === 0 ? { ...track, armed: true } : track));
      });
    }
    // De browser vragen deze opnames niet weg te gooien bij een volle schijf.
    void keepStorage();
    if (!(await rec.connect())) {
      setNotice(t.noInput);
      return;
    }

    const id =
      songIdRef.current ?? (await upsertSong(null, challengeId, title.trim() || t.untitled, data));
    if (!songIdRef.current) {
      songIdRef.current = id;
      setSongId(id);
      router.refresh();
    }
    armedRef.current = going.map((track) => ({
      id: track.id,
      channel: track.channel,
      stereo: !!track.stereo,
    }));
    if (!rec.start(armedRef.current)) {
      setNotice(t.noInput);
      return;
    }
    lapRef.current = -1;
    takeNoRef.current = takes.length;
    setRecording(true);
    // Schoon doek, op de maat van de tijdbalk zodat wat je tekent op zijn plek ligt.
    requestAnimationFrame(() => {
      for (const canvas of recordCanvas.current.values()) {
        if (!canvas) continue;
        canvas.width = Math.max(1, Math.round(canvas.getBoundingClientRect().width));
        canvas.height = Math.max(1, Math.round(canvas.getBoundingClientRect().height));
      }
    });
    await play(undefined, true);
  }

  async function stopRecording() {
    setRecording(false);
    stop();
    const results = await rec.stop();
    const finishing = lapRef.current;
    lapRef.current = -1;
    // Alleen afgeteld en toen gestopt: daar zit geen spel in.
    if (!results.size || finishing < 0) return;
    await uploadTakes(results, finishing + 1);
  }

  /** Een opname wat vroeger of later leggen. */
  async function nudgeTake(id: string, offsetMs: number) {
    forgetTake(id);
    setTakes((prev) => prev.map((take) => (take.id === id ? { ...take, offsetMs } : take)));
    await fetch(`/api/takes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offsetMs }),
    });
  }

  async function removeTake(id: string) {
    forgetTake(id);
    await removeLocalTake(id);
    update((d) => {
      if (!d.comp) return;
      for (const [bar, takeId] of Object.entries(d.comp)) if (takeId === id) delete d.comp[bar];
    });
    await fetch(`/api/takes/${id}`, { method: "DELETE" });
    await refreshTakes(songIdRef.current);
  }

  /**
   * Afspelen. Zonder deel speelt het hele stuk, of de lus als die aan staat;
   * met een deel speelt alleen dat deel, één keer.
   */
  async function play(fromSection?: number, forRecording = false) {
    transport.current?.stop();
    const flat = flatBars(data);
    if (!flat.length) return;

    let from = 0;
    let to = flat.length - 1;
    if (fromSection !== undefined) {
      from = sectionOffset(data, fromSection);
      to = from + data.sections[fromSection].bars.length - 1;
    } else if (loop) {
      from = loop.from;
      to = loop.to;
    }

    // De tijdbalk loopt altijd, ook door lege maten. Een afspeelknop die niets
    // doet omdat er nog geen akkoord staat legt niets uit; je wil de klik en de
    // playhead juist horen en zien terwijl je nog aan het invullen bent.
    const slice = flat.slice(from, to + 1);

    const looping = fromSection === undefined && !!loop;
    loopingRef.current = looping;
    rangeRef.current = { from, count: slice.length };
    fromBar.current = from;

    transport.current = await playBars(
      slice,
      {
        bpm,
        metronome,
        countIn,
        loop: looping ? { times: null } : null,
        chords: chordsAlong,
      },
      {
        onBar: (i) => {
          setPlayingAt(i === null ? null : i < 0 ? -1 : from + i);
          if (i === null) {
            moveHead(null);
            stopComp();
          }
        },
        onTick: moveHead,
        onLap: forRecording ? (lap) => void onLap(lap) : undefined,
      },
    );

    // En je gekozen opnames erbij, op hun plek in het arrangement. Tijdens het
    // opnemen niet: dan speel je over jezelf heen.
    if (!forRecording) {
      const slices = slicesFrom(comp, takes, from, to);
      if (slices.length) {
        compTransport.current = await playComp(
          slices,
          { startAt: transport.current.startsAt, originBar: from, barDur: transport.current.barDur },
          () => {},
        );
      }
    }
  }

  /** Alleen de speler stilzetten. Loopt er een opname, gebruik dan stopAll. */
  function stop() {
    transport.current?.stop();
    transport.current = null;
    stopComp();
    setPlayingAt(null);
    moveHead(null);
  }

  /**
   * De stopknop van het transport. Neem je op, dan is dit ook het einde van je
   * opname; anders verdween je spel in het niets omdat de opname bleef lopen
   * zonder ooit afgemaakt te worden.
   */
  /** Een spoor erbij, met het volgende kanaal van je kaart. */
  function addTrack() {
    update((d) => {
      const list = tracksOf(d);
      d.tracks = [
        ...list,
        {
          id: crypto.randomUUID(),
          name: t.trackN(list.length + 1),
          channel: Math.min(list.length, Math.max(0, rec.channels - 1)),
          armed: false,
        },
      ];
    });
  }

  async function stopAll() {
    if (recording) await stopRecording();
    else stop();
  }

  function stopComp() {
    compTransport.current?.stop();
    compTransport.current = null;
  }

  function update(fn: (draft: SongData) => void) {
    setData((prev) => {
      const next = structuredClone(prev) as SongData;
      fn(next);
      return next;
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-4 pb-4 sm:px-7">
      <TransportBar
        playing={playingAt !== null}
        countingIn={playingAt === -1}
        positionBar={playingAt !== null && playingAt >= 0 ? playingAt : null}
        onPlay={() => void play()}
        onStop={() => void stopAll()}
        bpm={bpm}
        onBpm={(n) => update((d) => void (d.bpm = n))}
        metronome={metronome}
        onMetronome={() => setMetronome((v) => !v)}
        chordsAlong={chordsAlong}
        onChordsAlong={() => setChordsAlong((v) => !v)}
        countIn={countIn}
        onCountIn={() => setCountIn((v) => !v)}
        output={
          rec.outputDeviceId
            ? (rec.outputs.find((d) => d.id === rec.outputDeviceId)?.label ?? null)
            : t.systemDefault
        }
        onResetOutput={() => rec.setOutputDeviceId("")}
        loop={loop}
        totalBars={total}
        onToggleLoop={() => setLoop(loop ? null : { from: 0, to: Math.max(0, total - 1) })}
        onClearLoop={() => setLoop(null)}
        recording={recording}
        onRecord={() => void startRecording()}
        onStopRecord={() => void stopRecording()}
        inputError={rec.error ? t.micDenied : notice}
      />

      <div className="flex min-h-0 flex-1 gap-3">
      {/* Links: wat er gevraagd wordt, met wie, en hoe ver je bent. */}
      <aside className="panel flex w-[19rem] shrink-0 flex-col gap-4 overflow-y-auto p-5">
        <div>
          <Link href={quest.backHref} className="label hover:text-[var(--ink)]">
            ← {t.back}
          </Link>
          <h1 className="display mt-2 text-[21px] leading-tight">{quest.title}</h1>
          <p className="mt-1 text-[13px] leading-snug text-[var(--ink-2)]">{quest.brief}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {companions.map((c) => (
            <span key={c.id} className="slot flex items-center gap-2 px-2 py-1.5">
              <SpiritLive spec={c.spec} size={44} />
              <span className="text-left">
                <span className="display block text-[13px] leading-none">{c.name}</span>
                <span className="block text-[10px] font-bold leading-none text-[var(--ink-3)]">
                  {c.keyLabel}
                </span>
              </span>
            </span>
          ))}
          <Link href={quest.changeHref} className="slot px-2.5 py-1 text-[11px] font-bold">
            {t.change}
          </Link>
        </div>

        <hr className="dotted" />

        <div>
          <div className="flex items-baseline justify-between">
            <h2 className="label">{t.asked}</h2>
            <span className="text-[12px] font-extrabold text-[var(--ink-2)]">
              {doneCount} / {results.length}
            </span>
          </div>
          <ul className="mt-3 space-y-3">
            {results.map((r, i) => (
              <li key={i} className="flex gap-2 text-[13px] leading-snug">
                <span className="mt-0.5 w-3.5 shrink-0">
                  {r.satisfied ? (
                    <Tick />
                  ) : (
                    <span
                      className="mt-0.5 block h-3 w-3 border-[1.5px] border-[var(--ink-3)]"
                      style={{ borderRadius: "3px 2px 4px 2px" }}
                    />
                  )}
                </span>
                <span>
                  <span
                    className={
                      r.satisfied
                        ? "text-[var(--ink-3)] line-through decoration-[var(--sage-deep)]"
                        : "text-[var(--ink)]"
                    }
                  >
                    {r.label}
                  </span>
                  {!r.satisfied && r.detail && (
                    <span className="mt-0.5 block text-[12px] text-[var(--rust)]">{r.detail}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[11.5px] text-[var(--ink-3)]">
            {!songId ? t.nothingYet : saved ? t.saved : t.saving}
          </p>
        </div>

        {earlier.length > 0 && (
          <>
            <hr className="dotted" />
            <div>
              <h2 className="label mb-2">{t.earlier}</h2>
              <ul className="space-y-1.5">
                {earlier.map((e) => (
                  <li key={e.id}>
                    <Link
                      href={`/song/${e.id}`}
                      className="slot flex items-center gap-2 px-2.5 py-1.5"
                    >
                      <span className="display flex-1 truncate text-[13px]">{e.title}</span>
                      <span
                        className={`text-[11px] font-extrabold ${
                          e.done === e.total ? "text-[var(--sage-deep)]" : "text-[var(--ink-3)]"
                        }`}
                      >
                        {e.done}/{e.total}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        {songId && (
          <div className="mt-auto flex gap-2 pt-2">
            <button onClick={startFresh} className="slot px-3 py-1.5 text-[12px] font-bold">
              {t.newSheet}
            </button>
            <form action={deleteSong.bind(null, songId, challengeId)}>
              <button className="slot px-3 py-1.5 text-[12px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]">
                {t.discard}
              </button>
            </form>
          </div>
        )}
      </aside>

      {/* Midden: het arrangement. Eén tijdbalk, delen naast elkaar. */}
      <section className="panel flex min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="display min-w-0 flex-1 border-b-2 border-dotted border-[var(--ink-3)] bg-transparent pb-0.5 text-[21px] outline-none focus:border-[var(--sage-deep)]"
            placeholder={t.untitled}
          />
          <span className="flex items-baseline gap-2 text-[13px] text-[var(--ink-2)]">
            <span className="italic">{t.writtenIn}</span>
            <KeyPicker
              value={data.key}
              onChange={(key) =>
                update((d) => {
                  const from = d.key;
                  d.key = key;
                  // Transponeer mee: je wil je idee behouden als je van toonsoort wisselt.
                  for (const s of d.sections) {
                    if (s.key) continue;
                    for (const b of s.bars)
                      if (b.chord) b.chord = transposeChord(b.chord, from, key);
                  }
                })
              }
            />
          </span>
          <button
            onClick={() =>
              update((d) =>
                void d.sections.push({
                  id: crypto.randomUUID(),
                  name: t.newPart,
                  bars: makeBars(4),
                }),
              )
            }
            className="slot px-3 py-1 text-[12px] font-bold text-[var(--ink-2)]"
          >
            + {t.addPart}
          </button>
          <button onClick={addTrack} className="slot px-3 py-1 text-[12px] font-bold text-[var(--ink-2)]">
            + {t.addTrack}
          </button>
        </div>

        <Arranger
          song={data}
          takes={takes}
          loop={loop}
          onSetLoop={setLoop}
          playingAt={playingAt}
          selected={selected}
          onSelect={setSelected}
          update={update}
          onPlaySection={(i) => void play(i)}
          playheadRef={playhead}
          recordRegionRef={recordRegion}
          recordCanvasRef={recordCanvas}
          scrollerRef={scroller}
          recording={recording}
          onDeleteTake={(id) => void removeTake(id)}
          onNudgeTake={(id, offsetMs) => void nudgeTake(id, offsetMs)}
          renderTrackHeader={(track) => (
            <TrackHeader
              track={track}
              channels={rec.channels}
              inputOpen={inputOpen}
              recording={recording && track.armed}
              analyser={() => rec.analyserFor(track.channel)}
              monitor={rec.monitoring.has(track.channel)}
              onMonitor={() => toggleMonitor(track.id)}
              onInput={(channel, stereo) =>
                updateTrack(track.id, (x) => {
                  x.channel = channel;
                  x.stereo = stereo;
                })
              }
              onGain={(db) => updateTrack(track.id, (x) => void (x.gainDb = db))}
              onChange={(fn) => updateTrack(track.id, fn)}
              onRemove={
                tracks.length > 1
                  ? () =>
                      update((d) => {
                        d.tracks = tracksOf(d).filter((x) => x.id !== track.id);
                      })
                  : undefined
              }
            />
          )}
        />

        {/* De tekst bij het deel dat je hebt aangeklikt. */}
        {section && (
          <div className="shrink-0">
            <label className="label mb-1 block">{t.lyricsOf(section.name)}</label>
            <textarea
              value={section.lyrics ?? ""}
              onChange={(e) =>
                update((d) => void (d.sections[selected].lyrics = e.target.value))
              }
              rows={3}
              placeholder={t.lyricsHint}
              className="panel-soft w-full resize-none p-3 text-[14px] leading-[1.7] outline-none"
            />
          </div>
        )}
      </section>

      {/* Rechts: de akkoorden om te pakken, dicht bij het raster. */}
      <aside className="panel hidden w-[21rem] shrink-0 space-y-3 overflow-y-auto p-4 xl:block">
        <ChordPalette songKey={data.key} />
        <KeyShapes songKey={data.key} />
      </aside>
      </div>
    </div>
  );
}

function Tick() {
  return (
    <svg className="tick" width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <path
        d="M1.5 7.5 L5 11 L12.5 2"
        fill="none"
        stroke="var(--sage-deep)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function KeyPicker({ value, onChange }: { value: Key; onChange: (k: Key) => void }) {
  const { t: words } = useT();
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <select value={value.tonic} onChange={(e) => onChange({ ...value, tonic: e.target.value })}>
        {KEY_CHOICES.map((k) => (
          <option key={k} value={k}>{k}</option>
        ))}
      </select>
      <select
        value={value.mode}
        onChange={(e) => onChange({ ...value, mode: e.target.value as Mode })}
      >
        <option value="major">{words.major}</option>
        <option value="minor">{words.minor}</option>
      </select>
    </span>
  );
}
