"use client";

// Het Edit-venster van de studio, in de stijl van Pro Tools (docs/architectuur.md).
// Tijdlijn met rulers (maten, tijd, toonsoort, akkoorden, markers), sporen met
// de echte opnames, en rechts het Theory-paneel. Alles wat er staat komt uit het
// stuk en uit de gecontroleerde theoriecode; hier wordt niets met de hand gezet.
//
// De tellers en de afspeelpositie gaan buiten React om (refs), zoals de meters
// elders in de app: zestig keer per seconde de staat verzetten laat alles
// hertekenen.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Song, Take } from "@/db/schema";
import type { Lang } from "@/i18n/dict";
import { STUDIO, StudioDict } from "@/i18n/studio";
import { flatBars, sectionKey, SongData, StudioState, totalBars, TrackSpec, tracksOf } from "@/lib/song";
import {
  analyzeChord,
  chordSpelling,
  degreeOf,
  diatonicSymbols,
  Key,
  noteName,
  parseChord,
} from "@/lib/theory";
import { keySignature } from "@/lib/keyfacts";
import { voicingsFor, Voicing } from "@/lib/chords";
import { playBars, Transport } from "@/lib/audio";
import { CompTransport, forgetTake, peaksFor, playComp, playTake, slicesFrom, takeIsHere, takeRange } from "@/lib/comp";
import { barSeconds, compForTrack, compWithoutTake, compWithPicks, CompPick, formatBbt, formatLength, formatMinSec, trackOfTake } from "@/lib/timeline";
import { useAudioSettings } from "@/lib/audioSettings";
import { useRecorder, Recording } from "@/lib/useRecorder";
import { formatDb, formatPan, getMixer, mixerNow } from "@/lib/mixer";
import { Meter } from "./Meter";
import { MixWindow, StripSpec } from "./MixWindow";
import { keepStorage, putTake, removeTake as removeLocalTake } from "@/lib/takeStore";
import { upsertSong } from "@/app/actions";
import { StudioMenus } from "./StudioMenus";
import { useHotkeys } from "./Hotkeys";
import { comboOf, tapBpm, TAP_RESET_MS, type CommandId } from "@/lib/hotkeys";
import { ChallengePanel, KeyPanel, SongPanel } from "./Panels";
import { checkAll, type Constraint } from "@/lib/constraints";
import { DICTS } from "@/i18n/dict";
import { ALL_KEYS, keyFromId, keyId } from "@/lib/keys";
import { parseNote, transposeChord } from "@/lib/theory";

const TRACK_COLORS = ["#e7a33b", "#d9823f", "#3fbf9f", "#3aa0c9", "#7b7bf0", "#e0629a", "#a8c94f", "#b58ae8", "#c9b45a"];
const MARKER_COLORS = ["#c9a26a", "#4fd3b5", "#f0a83c", "#b58ae8", "#e0629a", "#8fb4ff"];
const ROLE_COLOR: Record<number, string> = { 1: "var(--root)", 3: "var(--third)", 5: "var(--fifth)", 7: "#b79cff" };


function keyName(k: Key, s: StudioDict) {
  return `${k.tonic} ${k.mode === "major" ? s.major : s.minor}`;
}

interface History {
  past: SongData[];
  future: SongData[];
  at: number;
}

/** De stand van voor een wijziging bewaren, tenzij de vorige minder dan 600 ms geleden was. */
function remember(h: History, current: SongData) {
  const now = performance.now();
  if (now - h.at > 600) {
    h.past.push(current);
    if (h.past.length > 50) h.past.shift();
  }
  h.at = now;
  h.future = [];
}

type Armed = { id: string; channel: number; stereo: boolean };

export interface ChallengeInfo {
  title: string;
  brief: string;
  constraints: Constraint[];
}

export function EditWindow({ song, takes: initialTakes, lang, challenge }: { song: Song; takes: Take[]; lang: Lang; challenge: ChallengeInfo | null }) {
  const s = STUDIO[lang];
  const [data, setData] = useState<SongData>(song.data);
  const [takes, setTakes] = useState<Take[]>(initialTakes);
  const [title, setTitle] = useState(song.title);
  const bpm = data.bpm ?? 92;
  const bars = useMemo(() => flatBars(data), [data]);
  const total = Math.max(1, totalBars(data));
  const tracks = tracksOf(data);
  const firstTrackId = tracks[0].id;
  const [settings] = useAudioSettings();

  // ---------------------------------------------------------------- opslaan
  // Net als de werkplek: geen opslaan-knop. Elke wijziging gaat na een korte
  // pauze naar de server.
  const [pending, setPending] = useState(false);
  const [savedAt, setSavedAt] = useState(() => new Date(song.updatedAt));
  const dirty = useRef(false);
  // Ongedaan maken: de stand van voor elke wijziging. Wijzigingen kort achter
  // elkaar (een fader slepen, een rij akkoorden typen) zijn samen één stap.
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const history = useRef<History>({ past: [], future: [], at: 0 });
  function update(fn: (draft: SongData) => void) {
    remember(history.current, dataRef.current);
    dirty.current = true;
    setPending(true);
    setData((prev) => {
      const next = structuredClone(prev) as SongData;
      fn(next);
      return next;
    });
  }
  function travel(back: boolean) {
    const h = history.current;
    const to = back ? h.past.pop() : h.future.pop();
    if (!to) return;
    (back ? h.future : h.past).push(dataRef.current);
    h.at = 0;
    dirty.current = true;
    setPending(true);
    setData(to);
  }

  /** Akkoorden zetten vanaf een maat, geteld over alle delen heen. */
  function setChords(from: number, chords: string[]) {
    update((d) => {
      let i = 0;
      for (const section of d.sections) {
        for (const bar of section.bars) {
          const k = i - from;
          if (k >= 0 && k < chords.length) bar.chord = chords[k];
          i++;
        }
      }
    });
  }
  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => {
      dirty.current = false;
      void upsertSong(song.id, song.challengeId, title.trim() || s.untitled, data).then(() => {
        setPending(false);
        setSavedAt(new Date());
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [data, title, song.id, song.challengeId, s.untitled]);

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

  const takesRef = useRef(takes);
  useEffect(() => {
    takesRef.current = takes;
  }, [takes]);
  async function refreshTakes() {
    const res = await fetch(`/api/takes?songId=${song.id}`);
    if (res.ok) setTakes(await res.json());
  }

  // ---------------------------------------------------------------- weergave
  // Alles hieronder begint zoals het in het project bewaard is (SongData.studio).
  const saved0 = song.data.studio ?? {};
  const [barW, setBarW] = useState(saved0.zoom ?? 72);
  const [cursor, setCursor] = useState(saved0.cursor ?? 0); // in maten, vanaf nul
  const [sel, setSel] = useState<{ from: number; to: number } | null>(
    saved0.sel !== undefined ? saved0.sel : data.loop ? { from: data.loop.from, to: data.loop.to + 1 } : null,
  );
  const [selected, setSelected] = useState(saved0.selected && tracks.some((t) => t.id === saved0.selected) ? saved0.selected : firstTrackId);
  const [click, setClick] = useState(saved0.click ?? true);
  const [countIn, setCountIn] = useState(saved0.countIn ?? false);
  const [loop, setLoop] = useState(saved0.loop ?? !!data.loop);
  const chordGuide = true; // dempen gaat via de M van het begeleidingsspoor
  const [mute, setMute] = useState<Record<string, boolean>>(saved0.mute ?? {});
  const [solo, setSolo] = useState<Record<string, boolean>>(saved0.solo ?? {});
  const [playing, setPlaying] = useState(false);
  /** Edit of Mix, zoals de twee hoofdvensters van Pro Tools. Cmd/Ctrl + = wisselt. */
  const [view, setView] = useState<"edit" | "mix">(saved0.view ?? "edit");
  /** Welk paneel rechts open staat. */
  const [tab, setTab] = useState<"theory" | "key" | "song" | "challenge">(
    saved0.tab && (saved0.tab !== "challenge" || challenge) ? saved0.tab : challenge ? "challenge" : "theory",
  );
  /** Welk spoor hernoemd wordt, en waar: in de sporenlijst of in de spoorkop. */
  const [renaming, setRenaming] = useState<{ id: string; at: "side" | "head" } | null>(null);
  const [addMenu, setAddMenu] = useState(false);
  useEffect(() => {
    if (!addMenu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest?.(".addw")) setAddMenu(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [addMenu]);
  const [meta, setMeta] = useState<"title" | "tempo" | "key" | null>(null);
  const [transposeToo, setTransposeToo] = useState(true);
  const results = useMemo(() => (challenge ? checkAll(challenge.constraints, data, DICTS[lang]) : []), [challenge, data, lang]);

  function rename(next: string) {
    setMeta(null);
    const t = next.trim();
    if (!t || t === title) return;
    dirty.current = true;
    setPending(true);
    setTitle(t);
  }

  /** De toonsoort van het stuk wijzigen, desgewenst met alle akkoorden mee. */
  function changeKey(id: string) {
    setMeta(null);
    const to = keyFromId(id);
    if (!to) return;
    update((d) => {
      const from = d.key;
      // Meeverplaatsen kan alleen bij dezelfde modus: C majeur naar D majeur
      // schuift alles een hele toon. Van majeur naar mineur is geen verschuiving
      // maar een ander stuk, dus dan blijven de akkoorden staan.
      if (transposeToo && from.mode === to.mode) {
        const delta = ((parseNote(to.tonic) ?? 0) - (parseNote(from.tonic) ?? 0) + 12) % 12;
        for (const sec of d.sections) {
          for (const bar of sec.bars) if (bar.chord.trim()) bar.chord = transposeChord(bar.chord, from, to);
          // Een deel in een eigen toonsoort schuift even ver mee, gespeld zoals gangbaar.
          const own = sec.key;
          if (own) {
            const pc = ((parseNote(own.tonic) ?? 0) + delta) % 12;
            sec.key = ALL_KEYS.find((k) => k.mode === own.mode && parseNote(k.tonic) === pc) ?? own;
          }
        }
      }
      d.key = to;
    });
  }

  /**
   * Een spoor erbij, mono of stereo, zoals bij New Track in Pro Tools. Het krijgt
   * de eerste ingang die nog vrij is; een stereospoor een vrij paar (1-2, 3-4).
   */
  function addTrack(stereo: boolean) {
    setAddMenu(false);
    update((d) => {
      const list = tracksOf(d);
      const used = new Set(list.flatMap((t) => (t.stereo ? [t.channel, t.channel + 1] : [t.channel])));
      let channel = 0;
      while (stereo ? used.has(channel) || used.has(channel + 1) : used.has(channel)) channel += stereo ? 2 : 1;
      d.tracks = [...list, { id: crypto.randomUUID(), name: `${s.trackWord} ${list.length + 1}`, channel, stereo, armed: false }];
    });
  }

  // ---------------------------------------------------------------- spoorhoogte
  // Zoals in Pro Tools: van heel klein tot heel groot. Slepen aan de onderrand,
  // of Ctrl/Cmd + pijl omhoog/omlaag voor het geselecteerde spoor.
  // Kleiner dan 46 past de kop niet meer: dan vallen de naam en de knoppen weg.
  const HEIGHTS = [46, 72, 110, 160, 240];
  const DEFAULT_H = 46;
  /** Tijdens het slepen alleen hier, pas bij loslaten in het stuk. */
  const [dragH, setDragH] = useState<{ id: string; h: number } | null>(null);
  const resizing = useRef<{ id: string; y: number; h: number } | null>(null);
  const heightOf = (tr: TrackSpec) => (dragH?.id === tr.id ? dragH.h : (tr.height ?? DEFAULT_H));
  function setHeight(id: string, h: number) {
    const v = Math.max(HEIGHTS[0], Math.min(320, Math.round(h)));
    updateTrack(id, (x) => void (v <= DEFAULT_H ? delete x.height : (x.height = v)));
  }
  function stepHeight(dir: 1 | -1) {
    const tr = tracks.find((t) => t.id === selected);
    if (!tr) return;
    const h = tr.height ?? DEFAULT_H;
    const next = dir > 0 ? HEIGHTS.find((x) => x > h) : [...HEIGHTS].reverse().find((x) => x < h);
    if (next) setHeight(tr.id, next);
  }
  const resizer = (tr: TrackSpec) => (
    <div
      className="resize"
      title={s.resizeHint}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => { e.stopPropagation(); setHeight(tr.id, DEFAULT_H); }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        resizing.current = { id: tr.id, y: e.clientY, h: tr.height ?? DEFAULT_H };
      }}
      onPointerMove={(e) => {
        const r = resizing.current;
        if (!r) return;
        setDragH({ id: r.id, h: Math.max(HEIGHTS[0], Math.min(320, r.h + e.clientY - r.y)) });
      }}
      onPointerUp={() => {
        const r = resizing.current;
        resizing.current = null;
        if (r && dragH?.id === r.id) setHeight(r.id, dragH.h);
        setDragH(null);
      }}
    />
  );

  function deleteTrack(id: string, name: string) {
    if (tracksOf(data).length <= 1 || !window.confirm(s.deleteTrackAsk(name))) return;
    update((d) => void (d.tracks = tracksOf(d).filter((t) => t.id !== id)));
    if (selected === id) setSelected(tracks.find((t) => t.id !== id)?.id ?? "");
  }

  const mainRef = useRef<HTMLSpanElement>(null);
  const subRef = useRef<HTMLSpanElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const transport = useRef<Transport | null>(null);
  const comps = useRef<CompTransport[]>([]);

  const showPos = useCallback(
    (pos: number) => {
      if (mainRef.current) mainRef.current.textContent = formatBbt(pos);
      if (subRef.current) subRef.current.textContent = formatMinSec(pos, bpm);
      if (headRef.current) headRef.current.style.transform = `translateX(${pos * barW}px)`;
    },
    [barW, bpm],
  );
  useEffect(() => showPos(cursor), [cursor, showPos]);

  // ---------------------------------------------------------------- ingang
  // De ingang gaat open zodra er een spoor scherpstaat, zodat de meter meteen
  // laat zien of er iets binnenkomt. Eén poging per samenstelling.
  const rec = useRecorder();
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Welke sporen je nu meeluistert. Bewust niet in het stuk: zie song.ts. */
  const [monitoring, setMonitoring] = useState<ReadonlySet<string>>(new Set());
  const armedKey = tracks.filter((tr) => tr.armed).map((tr) => `${tr.id}:${tr.channel}`).join(",");
  const tried = useRef("");
  const connect = rec.connect;
  useEffect(() => {
    if (!armedKey || tried.current === armedKey) return;
    tried.current = armedKey;
    void connect();
  }, [armedKey, connect]);

  const gainKey = tracks.map((tr) => `${tr.channel}:${tr.gainDb ?? 0}`).join(",");
  const setGain = rec.setGain;
  useEffect(() => {
    for (const pair of gainKey.split(",")) {
      const [channel, db] = pair.split(":");
      setGain(Number(channel), Number(db));
    }
  }, [gainKey, setGain]);

  const monitorKey = tracks.map((tr) => `${tr.channel}:${monitoring.has(tr.id) ? 1 : 0}`).join(",");
  const setMonitor = rec.setMonitor;
  const inputOpen = rec.open;
  useEffect(() => {
    for (const pair of monitorKey.split(",")) {
      const [channel, on] = pair.split(":");
      setMonitor(Number(channel), on === "1");
    }
  }, [monitorKey, inputOpen, setMonitor]);

  function toggleMonitor(id: string) {
    setMonitoring((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // ---------------------------------------------------------------- afspelen
  const anySolo = Object.values(solo).some(Boolean);
  const audible = (id: string) => (anySolo ? !!solo[id] : !mute[id]);

  function stopComps() {
    comps.current.forEach((c) => c.stop());
    comps.current = [];
  }

  function stop() {
    transport.current?.stop();
    transport.current = null;
    stopComps();
    setPlaying(false);
    showPos(cursor);
  }

  /**
   * Afspelen vanaf de cursor, of over de selectie (in een lus als Loop aan
   * staat). Bij opnemen loopt hetzelfde: je hoort de klik, de akkoorden en de
   * andere sporen, alleen niet de sporen waarop je nu speelt.
   */
  async function run(forRecording: boolean) {
    const from = sel ? sel.from : Math.floor(cursor);
    const to = sel ? sel.to : total;
    const length = to - from;
    if (length <= 0) return false;
    const looping = loop && !!sel;
    loopingRef.current = looping;
    rangeRef.current = { from, count: length };
    const skip = new Set(forRecording ? armedRef.current.map((a) => a.id) : []);
    setPlaying(true);
    const mixer = await getMixer();

    const t = await playBars(
      bars.slice(from, to),
      {
        bpm,
        metronome: click,
        countIn,
        loop: looping ? { times: null } : null,
        chords: chordGuide,
        // Dempen en faders doet het mengpaneel, dus dat werkt ook midden in het stuk.
        outs: { click: mixer.input("__click"), chords: mixer.input("__chords") },
      },
      {
        onBar(i) {
          if (i !== null) return;
          // Het eind van het bereik. Liep er een opname, dan is die nu af.
          transport.current = null;
          stopComps();
          setPlaying(false);
          if (recordingRef.current) void stopRecording();
          else showPos(cursor);
        },
        onTick(p) {
          if (p < 0) return;
          const at = from + (looping ? p % length : Math.min(p, length));
          showPos(at);
          if (recordingRef.current) drawLive(at, from);
        },
        onLap(lap) {
          // De volgende ronde alvast inplannen, zodat hij op tijd klinkt.
          if (looping && transport.current) startComps(from, to, transport.current.startsAt + (lap + 1) * length * transport.current.barDur, transport.current.barDur);
          if (forRecording) void onLap(lap);
        },
      },
    );
    transport.current = t;
    startComps(from, to, t.startsAt, t.barDur);
    return true;

    function startComps(a: number, b: number, at: number, barDur: number) {
      for (const tr of tracks) {
        if (skip.has(tr.id)) continue;
        const own = takes.filter((tk) => trackOfTake(tk, firstTrackId) === tr.id);
        const slices = slicesFrom(compForTrack(data, takes, tr.id, firstTrackId), own, a, b - 1);
        if (!slices.length) continue;
        void playComp(slices, { startAt: at, originBar: a, barDur, out: mixer.input(tr.id) }, () => {}).then(
          (c) => c && comps.current.push(c),
        );
      }
    }
  }

  function play() {
    if (recordingRef.current) return void stopRecording();
    if (transport.current) return stop();
    void run(false);
  }

  // ---------------------------------------------------------------- opnemen
  const recordingRef = useRef(false);
  const armedRef = useRef<Armed[]>([]);
  /** De ronde die nu loopt. Min één: we tellen nog af, of de eerste knip moet nog komen. */
  const lapRef = useRef(-1);
  const rangeRef = useRef({ from: 0, count: 0 });
  const loopingRef = useRef(false);
  const takeNoRef = useRef(0);
  /** Per spoor het blok dat meegroeit en het doek waarop de golfvorm meeloopt. */
  const liveRegion = useRef(new Map<string, HTMLDivElement | null>());
  const liveCanvas = useRef(new Map<string, HTMLCanvasElement | null>());
  const liveBuf = useRef<Float32Array<ArrayBuffer> | null>(null);

  function clearLive() {
    for (const el of liveRegion.current.values()) if (el) el.style.display = "none";
    for (const c of liveCanvas.current.values()) {
      if (!c) continue;
      c.width = Math.max(1, Math.round(c.clientWidth));
      c.height = Math.max(1, Math.round(c.clientHeight));
    }
  }

  /** Het blok laten meegroeien en op de plek van de playhead een streepje golfvorm zetten. */
  function drawLive(at: number, from: number) {
    const lapFrom = loopingRef.current ? from : rangeRef.current.from;
    for (const a of armedRef.current) {
      const region = liveRegion.current.get(a.id);
      if (region) {
        region.style.display = "block";
        region.style.left = `${lapFrom * barW}px`;
        region.style.width = `${Math.max(0, at - lapFrom) * barW}px`;
      }
      const canvas = liveCanvas.current.get(a.id);
      const node = rec.analyserFor(a.channel);
      const g = canvas?.getContext("2d");
      if (!canvas || !node || !g) continue;
      if (!liveBuf.current || liveBuf.current.length !== node.fftSize) liveBuf.current = new Float32Array(node.fftSize);
      node.getFloatTimeDomainData(liveBuf.current);
      let peak = 0;
      for (const v of liveBuf.current) peak = Math.max(peak, Math.abs(v));
      const h = canvas.height - 12;
      const half = (Math.min(1, peak) * h) / 2;
      g.fillStyle = "rgba(0,0,0,.62)";
      // Altijd een haartje, anders is een stil stuk helemaal onzichtbaar.
      g.fillRect(Math.round(at * barW), 12 + h / 2 - half, 2, Math.max(1, half * 2));
    }
  }

  async function uploadTakes(results: Map<string, Recording>, round: number) {
    const inLoop = loopingRef.current;
    takeNoRef.current += 1;
    const number = takeNoRef.current;
    // Hoeveel maten je echt gespeeld hebt, niet hoe lang het bereik was.
    const perBar = barSeconds(bpm);
    const played = Math.max(1, Math.min(rangeRef.current.count, Math.round([...results.values()][0].ms / 1000 / perBar) || 1));
    const latency = rec.roundTripMs();
    const fresh: Take[] = [];
    await Promise.all(
      [...results.entries()].map(async ([trackId, result]) => {
        // Alleen de gegevens gaan naar de server; het geluid blijft op deze computer.
        const form = new FormData();
        form.set("songId", song.id);
        form.set("trackId", trackId);
        form.set("name", inLoop ? s.takeLapName(number, round) : s.takeName(number));
        form.set("durationMs", String(Math.round(result.ms)));
        form.set("startBar", String(rangeRef.current.from));
        form.set("barCount", String(played));
        form.set("bpm", String(bpm));
        form.set("lap", String(inLoop ? round : 0));
        form.set("mime", result.blob.type || "audio/webm");
        // Je spel staat de hele rondgang te laat in het bestand; dat gaat er bij het afspelen af.
        form.set("offsetMs", String(latency));
        const res = await fetch("/api/takes", { method: "POST", body: form });
        if (!res.ok) return;
        const row: Take = await res.json();
        await putTake(row.id, result.blob);
        fresh.push(row);
      }),
    );
    if (!fresh.length) return;

    // Wat je net opnam klinkt meteen mee, op zijn eigen spoor.
    const all = [...takesRef.current, ...fresh];
    const picks = fresh.map((row) => ({ trackId: trackOfTake(row, firstTrackId), takeId: row.id, from: row.startBar, to: row.startBar + row.barCount - 1 }));
    update((d) => Object.assign(d, compWithPicks(d, all, picks)));
    await refreshTakes();
  }

  /** Elke ronde knipt de opname door. De eerste knip gooit het aftellen weg. */
  async function onLap(lap: number) {
    if (!recordingRef.current) return;
    const previous = await rec.cut(armedRef.current);
    const finishing = lapRef.current;
    lapRef.current = lap;
    if (lap > 0) clearLive();
    if (finishing < 0 || !previous.size) return;
    await uploadTakes(previous, finishing + 1);
  }

  async function startRecording() {
    if (recordingRef.current) return;
    setNotice(null);
    if (transport.current) stop();
    // Staat er niets scherp, dan gaat het geselecteerde spoor mee. Een
    // opnameknop die niets doet legt niets uit.
    let going = tracks.filter((tr) => tr.armed);
    if (!going.length) {
      const pick = tracks.find((tr) => tr.id === selected) ?? tracks[0];
      going = [pick];
      updateTrack(pick.id, (tr) => void (tr.armed = true));
    }
    // De browser vragen deze opnames niet weg te gooien bij een volle schijf.
    void keepStorage();
    if (!(await rec.connect())) {
      setNotice(s.noInput);
      return;
    }
    armedRef.current = going.map((tr) => ({ id: tr.id, channel: tr.channel, stereo: !!tr.stereo }));
    if (!rec.start(armedRef.current)) {
      setNotice(s.noInput);
      return;
    }
    lapRef.current = -1;
    takeNoRef.current = takes.length;
    recordingRef.current = true;
    setRecording(true);
    requestAnimationFrame(clearLive);
    if (!(await run(true))) await stopRecording();
  }

  async function stopRecording() {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    stop();
    const results = await rec.stop();
    const finishing = lapRef.current;
    lapRef.current = -1;
    clearLive();
    // Alleen afgeteld en toen gestopt: daar zit geen spel in.
    if (!results.size || finishing < 0) return;
    await uploadTakes(results, finishing + 1);
  }

  function toggleRecord() {
    if (recordingRef.current) void stopRecording();
    else void startRecording();
  }

  // ---------------------------------------------------------------- akkoorden
  // Typen in de Chords-ruler: dubbelklik op een maat of tik een letter A tot G.
  // Uit het Theory-paneel klikken zet een akkoord op de selectie of de cursor.
  const [editing, setEditing] = useState<{ bar: number; text: string; typed?: boolean } | null>(null);
  const chordClip = useRef<string[]>([]);

  /** De maten waar een akkoordkeuze op slaat: de selectie, anders de cursormaat. */
  function chordTarget() {
    const at = Math.min(total - 1, Math.floor(cursor));
    return sel ? { from: sel.from, to: Math.min(total, sel.to) } : { from: at, to: at + 1 };
  }

  function putChord(symbol: string) {
    const { from, to } = chordTarget();
    setChords(from, Array.from({ length: to - from }, () => symbol));
  }

  function openChordEditor(bar: number, text?: string) {
    if (recordingRef.current) return;
    const b = Math.max(0, Math.min(total - 1, bar));
    setSel(null);
    setCursor(b);
    setEditing({ bar: b, text: text ?? bars[b]?.chord.trim() ?? "", typed: text !== undefined });
  }

  /** Wat het invoerveld teruggeeft: null is annuleren. */
  function chordEdited(bar: number, value: string | null, move: "close" | "next" | "prev") {
    if (value !== null && value !== (bars[bar]?.chord.trim() ?? "")) setChords(bar, [value]);
    const nextBar = move === "prev" ? bar - 1 : bar + 1;
    if (move !== "close" && nextBar >= 0 && nextBar < total) {
      setCursor(nextBar);
      setEditing({ bar: nextBar, text: bars[nextBar]?.chord.trim() ?? "" });
      return;
    }
    setEditing(null);
    if (value !== null && move === "close") setCursor(Math.min(total - 1, bar + 1));
  }

  /** De toetsen voor akkoorden en ongedaan maken. Waar als de toets gebruikt is. */
  /** A tot en met G zonder modifier: een akkoord typen op de cursor. */
  function chordKey(e: KeyboardEvent): boolean {
    if (view !== "edit" || recordingRef.current) return false;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[a-g]$/i.test(e.key)) {
      openChordEditor(Math.floor(cursor), e.key.toUpperCase());
      return true;
    }
    return false;
  }

  const barFromEvent = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.floor((e.clientX - r.left) / barW);
  };

  // ---------------------------------------------------------------- takes kiezen
  // Elk spoor klapt open in een baan per take, zoals de playlists in Pro Tools.
  // Klik of sleep over de maten van een take: die maten klinken dan uit die take.
  const [openTakes, setOpenTakes] = useState<Record<string, boolean>>(saved0.openTakes ?? {});
  const [picking, setPicking] = useState<CompPick | null>(null);
  const [auditioning, setAuditioning] = useState<string | null>(null);
  const audition = useRef<CompTransport | null>(null);

  function pick(p: CompPick) {
    update((d) => Object.assign(d, compWithPicks(d, takesRef.current, [p])));
  }

  async function listen(id: string) {
    audition.current?.stop();
    audition.current = null;
    if (auditioning === id) return setAuditioning(null);
    if (transport.current) stop();
    setAuditioning(id);
    audition.current = await playTake(id, () => {
      audition.current = null;
      setAuditioning((cur) => (cur === id ? null : cur));
    });
    if (!audition.current) setAuditioning(null);
  }

  async function removeTake(take: Take) {
    if (!window.confirm(s.deleteTakeAsk(take.name))) return;
    if (auditioning === take.id) {
      audition.current?.stop();
      setAuditioning(null);
    }
    forgetTake(take.id);
    update((d) => Object.assign(d, compWithoutTake(d, takesRef.current, take.id)));
    await removeLocalTake(take.id);
    await fetch(`/api/takes/${take.id}`, { method: "DELETE" });
    await refreshTakes();
  }

  // Spatie: afspelen of stoppen (ook van een opname). Enter: naar het begin.
  // F12 of Cmd/Ctrl+Spatie: opnemen, zoals in Pro Tools.
  // ---------------------------------------------------------------- tap tempo
  // Tap mee op de TAP-knop of zijn toets. Het tempo loopt live mee in het
  // venster en wordt pas gezet als je even stopt, zodat het één stap is om
  // terug te draaien.
  const taps = useRef<number[]>([]);
  const tapTimer = useRef<number | null>(null);
  const [tapped, setTapped] = useState<number | null>(null);
  /** `now` is de tijdstempel van de klik of toets (Event.timeStamp, in ms). */
  function tap(now: number) {
    if (recordingRef.current) return;
    const last = taps.current[taps.current.length - 1];
    if (last !== undefined && now - last > TAP_RESET_MS) taps.current = [];
    taps.current = [...taps.current.slice(-8), now];
    const bpmNow = tapBpm(taps.current);
    setTapped(bpmNow ?? -1);
    if (tapTimer.current) window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      const final = tapBpm(taps.current);
      taps.current = [];
      setTapped(null);
      if (final && final !== bpmRef.current) update((d) => void (d.bpm = final));
    }, 1500);
  }
  const bpmRef = useRef(bpm);
  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  // Alle sneltoetsen lopen via de set die je gekozen hebt (Hotkeys.tsx). Hier
  // staat alleen wat elk commando doet. A tot G typen een akkoord, behalve als
  // je set zo'n letter aan een commando gegeven heeft.
  const hot = useHotkeys();
  const cmdRun = useRef<Partial<Record<CommandId, (e: Event) => void>>>({});
  const chordLetter = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const keys = useRef({ stop: () => {} });
  useEffect(() => {
    const selTrack = () => tracks.find((t) => t.id === selected);
    const toStart = () => {
      if (recordingRef.current) void stopRecording();
      else stop();
      setSel(null);
      setCursor(0);
    };
    keys.current = { stop: toStart };
    chordLetter.current = chordKey;
    cmdRun.current = {
      play,
      stop: () => (recordingRef.current ? void stopRecording() : stop()),
      toStart,
      record: toggleRecord,
      loop: () => setLoop((v) => !v),
      click: () => setClick((v) => !v),
      countIn: () => setCountIn((v) => !v),
      tapTempo: (e) => tap(e.timeStamp),
      toggleEditMix: () => setView((v) => (v === "edit" ? "mix" : "edit")),
      showEdit: () => setView("edit"),
      showMix: () => setView("mix"),
      newMono: () => !recording && addTrack(false),
      newStereo: () => !recording && addTrack(true),
      renameTrack: () => selTrack() && view === "edit" && setRenaming({ id: selected, at: "head" }),
      armTrack: () => {
        const t = selTrack();
        if (t && !recording) updateTrack(t.id, (x) => void (x.armed = !x.armed));
      },
      muteTrack: () => setMute((m) => ({ ...m, [selected]: !m[selected] })),
      soloTrack: () => setSolo((m) => ({ ...m, [selected]: !m[selected] })),
      taller: () => stepHeight(1),
      shorter: () => stepHeight(-1),
      undo: () => travel(true),
      redo: () => travel(false),
      copy: () => {
        if (view !== "edit" || recordingRef.current) return;
        const { from, to } = chordTarget();
        chordClip.current = bars.slice(from, to).map((b) => b.chord.trim());
      },
      paste: () => {
        if (view !== "edit" || recordingRef.current || !chordClip.current.length) return;
        const start = sel ? sel.from : Math.min(total - 1, Math.floor(cursor));
        setChords(start, chordClip.current.slice(0, total - start));
      },
      clear: () => {
        if (view !== "edit" || recordingRef.current) return;
        const { from, to } = chordTarget();
        setChords(from, Array.from({ length: to - from }, () => ""));
      },
      zoomIn: () => setBarW((w) => Math.min(240, Math.round(w * 1.25))),
      zoomOut: () => setBarW((w) => Math.max(24, Math.round(w / 1.25))),
    };
  });
  const hotRef = useRef(hot);
  useEffect(() => {
    hotRef.current = hot;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      // Een zwevend venster (Tools, Setup) heeft zijn eigen toetsen.
      if (document.querySelector(".studio .win-overlay")) return;
      const combo = comboOf(e, hotRef.current.mac);
      const cmd = combo ? hotRef.current.commandFor(combo) : null;
      const fn = cmd ? cmdRun.current[cmd] : undefined;
      // Een ingedrukt gehouden toets herhaalt alleen waar dat zin heeft.
      if (fn && e.repeat && !["taller", "shorter", "zoomIn", "zoomOut", "undo", "redo"].includes(cmd!)) {
        e.preventDefault();
        return;
      }
      if (fn) {
        e.preventDefault();
        fn(e);
      } else if (chordLetter.current(e)) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(
    () => () => {
      transport.current?.stop();
      comps.current.forEach((c) => c.stop());
      audition.current?.stop();
    },
    [],
  );

  /** De keuzes voor de ingang: elk kanaal los, en elk paar voor stereo. */
  const inputChoices: { value: string; label: string }[] = [];
  // Altijd minstens 1-2, ook als de kaart nog niet verbonden is: dan kun je
  // vooraf een stereospoor neerzetten. Verbind je een kaart met meer ingangen,
  // dan komen die erbij.
  const inputCount = Math.max(2, rec.channels, ...tracks.map((tr) => tr.channel + (tr.stereo ? 2 : 1)));
  for (let c = 0; c < inputCount; c++) inputChoices.push({ value: `${c}`, label: s.input(c + 1, false) });
  for (let c = 0; c + 1 < inputCount; c += 2) inputChoices.push({ value: `${c}s`, label: s.input(c + 1, true) });

  // ---------------------------------------------------------------- selecteren
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const barAt = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(total, (e.clientX - r.left) / barW));
  };
  const onDown = (e: React.PointerEvent<HTMLElement>) => {
    if (recordingRef.current) return;
    if (playing) stop();
    e.currentTarget.setPointerCapture(e.pointerId);
    const b = Math.floor(barAt(e));
    drag.current = { start: b, moved: false };
    setCursor(b);
    setSel(null);
  };
  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const b = Math.floor(barAt(e));
    if (b === drag.current.start && !drag.current.moved) return;
    drag.current.moved = true;
    const a = drag.current.start;
    setSel({ from: Math.min(a, b), to: Math.max(a, b) + 1 });
    setCursor(Math.min(a, b));
  };
  const onUp = () => {
    drag.current = null;
  };
  const tlProps = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp };

  // ---------------------------------------------------------------- inhoud
  const width = total * barW;
  const sections = useMemo(
    () =>
      data.sections.map((sec, i) => ({
        name: sec.name,
        from: data.sections.slice(0, i).reduce((n, x) => n + x.bars.length, 0),
        len: sec.bars.length,
        key: sectionKey(data, sec),
        color: MARKER_COLORS[i % MARKER_COLORS.length],
      })),
    [data],
  );
  const curBar = Math.min(total - 1, Math.floor(cursor));
  const curSection = sections.find((x) => curBar >= x.from && curBar < x.from + x.len);
  const secondsLabel = Array.from({ length: Math.ceil((total * 4 * 60) / bpm / 5) + 1 }, (_, i) => i * 5);
  const gridBg = `repeating-linear-gradient(90deg, transparent 0 ${barW - 1}px, rgba(255,255,255,.07) ${barW - 1}px ${barW}px)`;
  const lat = settings.latencyMs;

  // ---------------------------------------------------------------- studiostand bewaren
  // Wat je in de studio instelt hoort bij het project, net als in een DAW. Een
  // korte pauze na de laatste wijziging gaat het mee met het gewone opslaan,
  // zonder een stap voor ongedaan maken te worden.
  const studioState = JSON.stringify({
    zoom: barW, cursor, sel, click, countIn, loop, view, tab, selected,
    mute: Object.fromEntries(Object.entries(mute).filter(([, v]) => v)),
    solo: Object.fromEntries(Object.entries(solo).filter(([, v]) => v)),
    openTakes: Object.fromEntries(Object.entries(openTakes).filter(([, v]) => v)),
  });
  const firstStudio = useRef(studioState);
  useEffect(() => {
    // Alleen openen is geen wijziging: dan niet opslaan.
    if (!dataRef.current.studio && studioState === firstStudio.current) return;
    const timer = setTimeout(() => {
      if (JSON.stringify(dataRef.current.studio ?? null) === studioState) return;
      const next = JSON.parse(studioState) as StudioState;
      dirty.current = true;
      setPending(true);
      setData((prev) => ({
        ...prev,
        studio: next,
        // De lus ook in de oude vorm, maat tot en met maat.
        loop: next.loop && next.sel ? { from: next.sel.from, to: next.sel.to - 1 } : null,
      }));
    }, 400);
    return () => clearTimeout(timer);
  }, [studioState]);

  // ---------------------------------------------------------------- mengpaneel
  // Wat het mengpaneel moet doen, als tekst; verandert er iets, dan wordt het
  // doorgezet. Gedempt is een fader op niets, zodat het meteen stil is.
  const mixPlan = JSON.stringify({
    ch: [
      ...tracks.map((tr) => [tr.id, tr.volumeDb ?? 0, tr.pan ?? 0]),
      ["__click", data.mix?.click?.volumeDb ?? 0, data.mix?.click?.pan ?? 0],
      ["__chords", data.mix?.chords?.volumeDb ?? 0, data.mix?.chords?.pan ?? 0],
    ].map(([id, db, pan]) => [id, audible(id as string) ? db : -100, pan]),
    master: data.mix?.masterDb ?? 0,
  });
  useEffect(() => {
    const plan = JSON.parse(mixPlan) as { ch: [string, number, number][]; master: number };
    void getMixer().then((m) => {
      for (const [id, db, pan] of plan.ch) m.set(id, db, pan);
      m.setMaster(plan.master);
    });
  }, [mixPlan]);

  function setMix(part: "click" | "chords", fn: (x: { volumeDb?: number; pan?: number }) => void) {
    update((d) => {
      d.mix = { ...(d.mix ?? {}) };
      const x = { ...(d.mix[part] ?? {}) };
      fn(x);
      d.mix[part] = x;
    });
  }

  /** De meter van een spoor: de ingang als hij scherpstaat of je meeluistert, anders wat hij afspeelt. */
  const trackMeter = (tr: TrackSpec) => () => [
    rec.open && (tr.armed || monitoring.has(tr.id)) ? rec.analyserFor(tr.channel) : (mixerNow()?.meter(tr.id) ?? null),
  ];

  const recButtons = (tr: TrackSpec) => (
    <>
      <button
        className={`b rec ${tr.armed ? (recording ? "on" : "on blink") : ""}`}
        {...(tr.id === selected ? hot.hk("armTrack") : {})}
        title={s.recArm}
        disabled={recording}
        onClick={(e) => { e.stopPropagation(); updateTrack(tr.id, (x) => void (x.armed = !x.armed)); }}
      >●</button>
      <button
        className={`b inp ${monitoring.has(tr.id) ? "on" : ""}`}
        title={lat !== null ? `${s.inputMonitor}. ${s.monitorLag(Math.round(lat))}` : s.inputMonitor}
        onClick={(e) => { e.stopPropagation(); toggleMonitor(tr.id); }}
      >I</button>
    </>
  );
  const soloMute = (id: string) => (
    <>
      <button className={`b solo ${solo[id] ? "on" : ""}`} {...(id === selected ? hot.hk("soloTrack") : {})} onClick={() => setSolo((m) => ({ ...m, [id]: !m[id] }))}>S</button>
      <button className={`b mute ${mute[id] ? "on" : ""}`} {...(id === selected ? hot.hk("muteTrack") : {})} onClick={() => setMute((m) => ({ ...m, [id]: !m[id] }))}>M</button>
    </>
  );
  const inputSelect = (tr: TrackSpec) => (
    <select
      className="slot num"
      title={s.inputPick}
      disabled={recording}
      value={`${tr.channel}${tr.stereo ? "s" : ""}`}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const v = e.target.value;
        updateTrack(tr.id, (x) => {
          x.channel = parseInt(v, 10);
          x.stereo = v.endsWith("s");
        });
      }}
    >
      {inputChoices.map((c) => (
        <option key={c.value} value={c.value}>{c.label}</option>
      ))}
    </select>
  );

  const strips: StripSpec[] = [
    {
      id: "__click", name: s.clickTrack, color: "#8c8c8c", output: s.master,
      db: data.mix?.click?.volumeDb ?? 0, pan: data.mix?.click?.pan ?? 0,
      onDb: (db) => setMix("click", (x) => void (x.volumeDb = db)),
      onPan: (pan) => setMix("click", (x) => void (x.pan = pan)),
      meter: () => [mixerNow()?.meter("__click") ?? null],
      buttons: <div className="row">{soloMute("__click")}</div>,
    },
    {
      id: "__chords", name: s.chordTrack, color: "#d0b070", output: s.master,
      db: data.mix?.chords?.volumeDb ?? 0, pan: data.mix?.chords?.pan ?? 0,
      onDb: (db) => setMix("chords", (x) => void (x.volumeDb = db)),
      onPan: (pan) => setMix("chords", (x) => void (x.pan = pan)),
      meter: () => [mixerNow()?.meter("__chords") ?? null],
      buttons: <div className="row">{soloMute("__chords")}</div>,
    },
    ...tracks.map((tr, i): StripSpec => ({
      id: tr.id, name: tr.name, color: tr.color ?? TRACK_COLORS[i % TRACK_COLORS.length], output: s.master,
      db: tr.volumeDb ?? 0, pan: tr.pan ?? 0,
      onDb: (db) => updateTrack(tr.id, (x) => void (x.volumeDb = db)),
      onPan: (pan) => updateTrack(tr.id, (x) => void (x.pan = pan)),
      meter: trackMeter(tr),
      onRename: (name) => updateTrack(tr.id, (x) => void (x.name = name)),
      input: inputSelect(tr),
      buttons: (
        <>
          <div className="row">{recButtons(tr)}</div>
          <div className="row">{soloMute(tr.id)}</div>
        </>
      ),
    })),
    {
      id: "__master", name: s.master, color: "#e4e4e4", output: s.out, master: true,
      db: data.mix?.masterDb ?? 0, pan: null,
      onDb: (db) => update((d) => void (d.mix = { ...(d.mix ?? {}), masterDb: db })),
      meter: () => mixerNow()?.masterMeters ?? [null, null],
    },
  ];

  return (
    <div className={`studio ${hot.mapping ? "mapping" : ""}`}>
      <div className="appbar">
        <span className="brand">makemusic</span>
        <StudioMenus lang={lang} />
        {meta === "title" ? (
          <input
            className="ttl edit"
            defaultValue={title}
            autoFocus
            maxLength={120}
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") rename(e.currentTarget.value);
              if (e.key === "Escape") setMeta(null);
            }}
          />
        ) : (
          <span className="ttl" title={s.renameHint} onDoubleClick={() => setMeta("title")}>
            {view === "mix" ? s.mix : s.edit}: {title}
          </span>
        )}
        <span className="views">
          <button className={`b dark ${view === "edit" ? "on" : ""}`} {...hot.hk("showEdit")} onClick={() => setView("edit")}>{s.edit}</button>
          <button className={`b dark ${view === "mix" ? "on" : ""}`} {...hot.hk("showMix")} onClick={() => setView("mix")}>{s.mix}</button>
        </span>
      </div>

      {/* gereedschapsbalk */}
      <div className="tools">
        <div className="col">
          <div className="row">
            <button className="b dark" {...hot.hk("zoomOut")} title={s.zoomOut} onClick={() => setBarW((w) => Math.max(24, Math.round(w / 1.25)))}>
              −
            </button>
            <button className="b dark" {...hot.hk("zoomIn")} title={s.zoomIn} onClick={() => setBarW((w) => Math.min(240, Math.round(w * 1.25)))}>
              +
            </button>
          </div>
          <div className="row">
            <span className="b dark" style={{ width: 92, justifyContent: "space-between" }}>
              <span>{s.grid}</span>
              <span className="num" style={{ color: "var(--lcd)" }}>
                {s.gridBar}
              </span>
            </span>
          </div>
        </div>
        <div className="lcdbox counter">
          <span className="k">{s.main}</span>
          <span className="big num" ref={mainRef} />
          <span className="k">{s.sub}</span>
          <span className="sub num" ref={subRef} />
        </div>
        <div className="lcdbox mini num">
          <span className="k">{s.start}</span>
          <span className="v">{formatBbt(sel ? sel.from : cursor)}</span>
          <span className="k">{s.end}</span>
          <span className="v">{formatBbt(sel ? sel.to : cursor)}</span>
          <span className="k">{s.length}</span>
          <span className="v">{formatLength(sel ? sel.to - sel.from : 0)}</span>
        </div>
        <div className="transport">
          <button className="b" {...hot.hk("toStart")} title={s.toStart} onClick={() => keys.current.stop()}>
            <svg className="ico" viewBox="0 0 12 12"><path d="M2 2v8M10 2 4 6l6 4z" fill="currentColor" /></svg>
          </button>
          <button className="b" {...hot.hk("stop")} title={s.stop} onClick={() => (recordingRef.current ? void stopRecording() : stop())}>
            <svg className="ico" viewBox="0 0 12 12"><rect x="2" y="2" width="8" height="8" fill="currentColor" /></svg>
          </button>
          <button className={`b ${playing ? "on" : ""}`} {...hot.hk("play")} title={s.play} onClick={play}>
            <svg className="ico" viewBox="0 0 12 12"><path d="M3 1.5v9l7-4.5z" fill={playing ? "#fff" : "#5fe08a"} /></svg>
          </button>
          <button className={`b rec ${recording ? "on" : ""}`} {...hot.hk("record")} title={s.record} onClick={toggleRecord}>
            <svg className="ico" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="currentColor" /></svg>
          </button>
          <button className={`b ${loop ? "on" : ""}`} {...hot.hk("loop")} title={s.loop} onClick={() => setLoop((v) => !v)}>
            <svg className="ico" viewBox="0 0 14 12"><path d="M2 8V5a2 2 0 0 1 2-2h7l-2-2M12 4v3a2 2 0 0 1-2 2H3l2 2" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        </div>
        <div className="lcdbox mini num">
          <span className="k">{s.tempo}</span>
          {meta === "tempo" ? (
            <input
              className="v edit"
              type="number"
              min={30}
              max={300}
              defaultValue={bpm}
              autoFocus
              onBlur={(e) => {
                setMeta(null);
                const n = Math.round(Number(e.target.value));
                if (n >= 30 && n <= 300 && n !== bpm) update((d) => void (d.bpm = n));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setMeta(null);
              }}
            />
          ) : (
            <button className={`v click ${tapped !== null ? "tapping" : ""}`} disabled={recording} title={s.tempo} onClick={() => setMeta("tempo")}>
              {tapped !== null ? (tapped > 0 ? tapped.toFixed(2) : "- - -") : bpm.toFixed(2)}
            </button>
          )}
          <span className="k">{s.meter}</span>
          <span className="v">4/4</span>
          <span className="k">{s.key}</span>
          <button className="v click" disabled={recording} title={s.keyChange} onClick={() => setMeta(meta === "key" ? null : "key")}>{keyName(data.key, s)}</button>
        </div>
        {meta === "key" && (
          <div className="keypop">
            <select autoFocus value={keyId(data.key)} onChange={(e) => changeKey(e.target.value)}>
              {ALL_KEYS.map((k) => (
                <option key={keyId(k)} value={keyId(k)}>{keyName(k, s)}</option>
              ))}
            </select>
            <label>
              <input type="checkbox" checked={transposeToo} onChange={(e) => setTransposeToo(e.target.checked)} />
              {s.transpose}
            </label>
            <button className="b dark" onClick={() => setMeta(null)}>{s.close}</button>
          </div>
        )}
        <div className="col">
          <div className="row">
            <button className={`b ${click ? "on" : ""}`} {...hot.hk("click")} onClick={() => setClick((v) => !v)}>{s.click}</button>
            <button className={`b ${countIn ? "on" : ""}`} {...hot.hk("countIn")} onClick={() => setCountIn((v) => !v)}>{s.countIn}</button>
            <button className={`b tap ${tapped !== null ? "on" : ""}`} {...hot.hk("tapTempo")} title={s.tapHint} disabled={recording} onClick={(e) => tap(e.timeStamp)}>{s.tap}</button>
          </div>
        </div>
        {lat !== null && (
          <div className="lcdbox mini num" style={{ marginLeft: "auto" }}>
            <span className="k">Round trip</span>
            <span className="v">{lat.toFixed(1)} ms</span>
          </div>
        )}
      </div>

      {view === "mix" ? (
        <MixWindow strips={strips} s={s} />
      ) : (
      <div className="main">
        {/* lijst met sporen */}
        <div className="side">
          <div className="ph">
            {s.tracks}
            <span className="addw">
              <button className="b dark add" title={s.addTrack} disabled={recording} onClick={() => setAddMenu((v) => !v)}>+</button>
              {addMenu && (
                <span className="drop">
                  <button {...hot.hk("newMono")} onClick={() => addTrack(false)}>{s.monoTrack}<kbd>{hot.label("newMono")}</kbd></button>
                  <button {...hot.hk("newStereo")} onClick={() => addTrack(true)}>{s.stereoTrack}<kbd>{hot.label("newStereo")}</kbd></button>
                </span>
              )}
            </span>
          </div>
          <div className="list" style={{ flex: 1 }}>
            <div><i style={{ background: "#8c8c8c" }} />{s.clickTrack}</div>
            <div><i style={{ background: "#d0b070" }} />{s.chordTrack}</div>
            {tracks.map((tr, i) => (
              <div key={tr.id} className={selected === tr.id ? "s" : ""} onClick={() => setSelected(tr.id)} title={s.renameHint}>
                <i style={{ background: tr.color ?? TRACK_COLORS[i % TRACK_COLORS.length] }} />
                {renaming?.id === tr.id && renaming.at === "side" ? (
                  <input
                    className="rn"
                    defaultValue={tr.name}
                    autoFocus
                    maxLength={40}
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => {
                      setRenaming(null);
                      const v = e.target.value.trim();
                      if (v && v !== tr.name) updateTrack(tr.id, (x) => void (x.name = v));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <span className="tn" onDoubleClick={() => setRenaming({ id: tr.id, at: "side" })}>{tr.name}</span>
                )}
                {tracks.length > 1 && !recording && (
                  <button className="del" title={s.deleteTrack} onClick={(e) => { e.stopPropagation(); deleteTrack(tr.id, tr.name); }}>×</button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* tijdlijn */}
        <div className="edit">
          <div style={{ position: "relative", minWidth: "max-content" }}>
            <div className="lane ruler">
              <div className="hd">{s.barsBeats}</div>
              <div className="tl num" style={{ width }} {...tlProps}>
                {Array.from({ length: total }, (_, i) => (
                  <span key={i} className="t" style={{ left: i * barW }}>{(barW >= 36 || i % 2 === 0) ? i + 1 : ""}</span>
                ))}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.minSec}</div>
              <div className="tl num" style={{ width }} {...tlProps}>
                {secondsLabel.map((sec) => (
                  <span key={sec} className="t" style={{ left: ((sec * bpm) / 240) * barW }}>
                    {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}
                  </span>
                ))}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.keyRuler}</div>
              <div className="tl" style={{ width }} {...tlProps}>
                {sections
                  .filter((x, i) => i === 0 || x.key.tonic !== sections[i - 1].key.tonic || x.key.mode !== sections[i - 1].key.mode)
                  .map((x) => {
                    const sig = keySignature(x.key);
                    const sigText = sig.type === "none" ? "" : ` · ${sig.count} ${sig.type === "sharps" ? "#" : "b"} (${sig.notes.join(" ")})`;
                    return (
                      <span key={x.from} className="kb" style={{ left: x.from * barW, right: 0 }}>
                        {keyName(x.key, s)}{sigText}
                      </span>
                    );
                  })}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.chords}</div>
              <div className="tl" style={{ width }} {...tlProps} onDoubleClick={(e) => openChordEditor(barFromEvent(e))} title={s.chordEditHint}>
                {editing && bars[editing.bar] && (
                  <ChordInput
                    key={editing.bar}
                    left={editing.bar * barW}
                    initial={editing.text}
                    typed={!!editing.typed}
                    current={bars[editing.bar].chord.trim()}
                    keyOf={bars[editing.bar].key}
                    s={s}
                    onDone={(value, move) => chordEdited(editing.bar, value, move)}
                  />
                )}
                {bars.map((b, i) => {
                  const ch = b.chord.trim() ? parseChord(b.chord) : null;
                  const deg = ch ? analyzeChord(ch, b.key) : null;
                  return (
                    <span key={i} className={`t ch ${i === curBar ? "cur" : ""}`} style={{ left: i * barW, width: barW, overflow: "hidden" }}>
                      {b.chord.trim()}
                      {deg && barW >= 48 && <small>{deg.numeral}</small>}
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.markers}</div>
              <div className="tl" style={{ width }} {...tlProps}>
                {sections.map((x) => (
                  <span key={x.from} className="mk" style={{ left: x.from * barW + 2, background: x.color }}>
                    {x.name}
                  </span>
                ))}
              </div>
            </div>

            {/* klik en akkoordbegeleiding: echte sporen die je kunt dempen */}
            <PseudoTrack name={s.clickTrack} color="#8c8c8c" info={s.click} width={width} grid={gridBg} tl={tlProps}
              muted={!!mute.__click} soloed={!!solo.__click}
              onMute={() => setMute((m) => ({ ...m, __click: !m.__click }))}
              onSolo={() => setSolo((m) => ({ ...m, __click: !m.__click }))}
              meter={strips[0].meter} />
            <PseudoTrack name={s.chordTrack} color="#d0b070" info={s.instrument} width={width} grid={gridBg}
              tl={{ ...tlProps, onDoubleClick: (e: React.MouseEvent<HTMLElement>) => openChordEditor(barFromEvent(e)) }}
              muted={!!mute.__chords} soloed={!!solo.__chords}
              onMute={() => setMute((m) => ({ ...m, __chords: !m.__chords }))}
              onSolo={() => setSolo((m) => ({ ...m, __chords: !m.__chords }))}
              meter={strips[1].meter}>
              {bars.map((b, i) => b.chord.trim() ? (
                <div key={i} className="clip" style={{ left: i * barW + 1, width: barW - 2, background: "color-mix(in srgb,#d0b070 55%,#262628)" }}>
                  <span className="cn" style={{ background: "#d0b070" }}>{b.chord}</span>
                </div>
              ) : null)}
            </PseudoTrack>

            {tracks.map((tr, i) => {
              const color = tr.color ?? TRACK_COLORS[i % TRACK_COLORS.length];
              const own = takes.filter((tk) => trackOfTake(tk, firstTrackId) === tr.id);
              const comp = compForTrack(data, takes, tr.id, firstTrackId);
              return (
                <Fragment key={tr.id}>
                <div className={`lane trk ${selected === tr.id ? "sel" : ""}`} onClick={() => setSelected(tr.id)}>
                  <div className="hd" style={{ height: heightOf(tr) }}>
                    {resizer(tr)}
                    <span className="cb" style={{ background: color }} />
                    <div className="nmcol">
                      {renaming?.id === tr.id && renaming.at === "head" ? (
                        <input
                          className="name edit"
                          defaultValue={tr.name}
                          autoFocus
                          maxLength={40}
                          onClick={(e) => e.stopPropagation()}
                          onFocus={(e) => e.target.select()}
                          onBlur={(e) => {
                            setRenaming(null);
                            const v = e.target.value.trim();
                            if (v && v !== tr.name) updateTrack(tr.id, (x) => void (x.name = v));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                            if (e.key === "Escape") setRenaming(null);
                          }}
                        />
                      ) : (
                        <div className="name" title={s.renameHint} {...(selected === tr.id ? hot.hk("renameTrack") : {})} onDoubleClick={(e) => { e.stopPropagation(); setRenaming({ id: tr.id, at: "head" }); }}>
                          <span className="nm">{tr.name}</span>
                          {tr.stereo && <span className="st" title={s.stereoTrack}>st</span>}
                        </div>
                      )}
                      <div className="btns">
                        {recButtons(tr)}
                        {soloMute(tr.id)}
                        <button
                          className={`b lanes ${openTakes[tr.id] ? "on" : ""}`}
                          title={s.showTakes}
                          disabled={!own.length}
                          onClick={(e) => { e.stopPropagation(); setOpenTakes((m) => ({ ...m, [tr.id]: !m[tr.id] })); }}
                        >
                          <svg className="ico" viewBox="0 0 10 10"><path d={openTakes[tr.id] ? "M1 3h8L5 8z" : "M3 1v8l5-4z"} fill="currentColor" /></svg>
                        </button>
                      </div>
                    </div>
                    <div className="info">
                      {inputSelect(tr)}
                      <span className="slot">{s.takes(own.length)}</span>
                    </div>
                    <div className="vol num">
                      <span>vol <b>{formatDb(tr.volumeDb ?? 0)}</b></span>
                      <span>pan <b>{formatPan(tr.pan ?? 0)}</b></span>
                    </div>
                    <Meter sources={trackMeter(tr)} />
                  </div>
                  <div className="tl" style={{ width, height: heightOf(tr) }} {...tlProps}>
                    <div className="grid" style={{ background: gridBg }} />
                    {compRuns(own, comp).map((r) => (
                      <Clip key={`${r.take.id}:${r.from}`} take={r.take} from={r.from} to={r.to} color={color} barW={barW} bpm={bpm} away={s.notOnThisComputer} h={heightOf(tr)} />
                    ))}
                    <div className="clip live" ref={(el) => void liveRegion.current.set(tr.id, el)} style={{ display: "none" }}>
                      <span className="cn">{s.recording}</span>
                    </div>
                    <canvas className="livewave" ref={(el) => void liveCanvas.current.set(tr.id, el)} style={{ width }} />
                  </div>
                </div>
                {openTakes[tr.id] && [...own].reverse().map((tk) => {
                  const r = takeRange(tk);
                  const pv = picking && picking.takeId === tk.id ? picking : null;
                  const lit = (bar: number) => pv ? bar >= Math.min(pv.from, pv.to) && bar <= Math.max(pv.from, pv.to) : comp[String(bar)] === tk.id;
                  const barOf = (e: React.PointerEvent<HTMLElement>) => {
                    const box = e.currentTarget.getBoundingClientRect();
                    return Math.max(r.from, Math.min(r.to, r.from + Math.floor((e.clientX - box.left) / barW)));
                  };
                  return (
                    <div key={tk.id} className="lane trk take">
                      <div className="hd">
                        <span className="cb" style={{ background: color, opacity: 0.45 }} />
                        <div className="tname">{tk.name}</div>
                        <button className={`b ${auditioning === tk.id ? "on" : ""}`} title={s.listenTake} onClick={() => void listen(tk.id)}>
                          <svg className="ico" viewBox="0 0 12 12">{auditioning === tk.id ? <rect x="3" y="3" width="6" height="6" fill="currentColor" /> : <path d="M3 1.5v9l7-4.5z" fill="currentColor" />}</svg>
                        </button>
                        <button className="b" title={s.deleteTake} disabled={recording} onClick={() => void removeTake(tk)}>×</button>
                      </div>
                      <div className="tl" style={{ width }}>
                        <div className="grid" style={{ background: gridBg }} />
                        <Clip
                          take={tk} from={r.from} to={r.to} color={color} barW={barW} bpm={bpm} away={s.notOnThisComputer}
                          dim={(bar) => !lit(bar)}
                          title={s.pickHint}
                          handlers={{
                            onPointerDown: (e) => {
                              if (recording) return;
                              e.currentTarget.setPointerCapture(e.pointerId);
                              const bar = barOf(e);
                              setPicking({ trackId: tr.id, takeId: tk.id, from: bar, to: bar });
                            },
                            onPointerMove: (e) => {
                              if (!picking || picking.takeId !== tk.id) return;
                              const bar = barOf(e);
                              if (bar !== picking.to) setPicking({ ...picking, to: bar });
                            },
                            onPointerUp: () => {
                              if (picking && picking.takeId === tk.id) pick(picking);
                              setPicking(null);
                            },
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </Fragment>
              );
            })}

            {sel && <div className="selr" style={{ left: `calc(var(--hd) + ${sel.from * barW}px)`, width: (sel.to - sel.from) * barW }} />}
            <div className="cursor" style={{ left: `calc(var(--hd) + ${cursor * barW}px)` }} />
            <div className="playhead" ref={headRef} style={{ left: "var(--hd)", opacity: playing ? 1 : 0 }} />
          </div>
        </div>

        {/* theorie */}
        <div className="dock">
          <div className="dtab">
            {challenge && <button className={tab === "challenge" ? "on" : ""} onClick={() => setTab("challenge")}>{s.challengeTab}</button>}
            <button className={tab === "theory" ? "on" : ""} onClick={() => setTab("theory")}>{s.theory}</button>
            <button className={tab === "key" ? "on" : ""} onClick={() => setTab("key")}>{s.keyTab}</button>
            <button className={tab === "song" ? "on" : ""} onClick={() => setTab("song")}>{s.songTab}</button>
          </div>
          {tab === "theory" && (
            <Theory bar={bars[curBar]} barIndex={curBar} section={curSection?.name} s={s}
              onPick={putChord} targetBars={sel ? Math.min(total, sel.to) - sel.from : 1} />
          )}
          {tab === "key" && <KeyPanel keyAt={bars[curBar]?.key ?? data.key} s={s} />}
          {tab === "song" && (
            <SongPanel data={data} update={update} s={s}
              onBarsChanged={() => { setSel(null); setCursor((c) => Math.min(c, Math.max(0, totalBars(data) - 2))); }} />
          )}
          {tab === "challenge" && challenge && <ChallengePanel title={challenge.title} brief={challenge.brief} results={results} s={s} />}
        </div>
      </div>
      )}

      <div className="status num">
        <span>{title}</span>
        <span>{keyName(data.key, s)} · {bpm} bpm · {total} bars</span>
        {(rec.error || notice) && <span className="err">{rec.error ? s.micDenied : notice}</span>}
        <span className="r">{pending ? s.saving : s.saved(savedAt.toLocaleString(lang === "nl" ? "nl-NL" : "en-GB", { dateStyle: "short", timeStyle: "short" }))}</span>
      </div>
    </div>
  );
}

function PseudoTrack({
  name, color, info, width, grid, tl, muted, soloed, onMute, onSolo, meter, children,
}: {
  name: string; color: string; info: string; width: number; grid: string;
  tl: Record<string, unknown>; muted: boolean; soloed: boolean;
  onMute: () => void; onSolo: () => void; meter: () => (AnalyserNode | null)[]; children?: React.ReactNode;
}) {
  return (
    <div className="lane trk">
      <div className="hd">
        <span className="cb" style={{ background: color }} />
        <div className="nmcol">
          <div className="name">{name}</div>
          <div className="btns">
            <button className={`b solo ${soloed ? "on" : ""}`} onClick={onSolo}>S</button>
            <button className={`b mute ${muted ? "on" : ""}`} onClick={onMute}>M</button>
          </div>
        </div>
        <div className="info"><span className="slot">{info}</span></div>
        <Meter sources={meter} />
      </div>
      <div className="tl" style={{ width }} {...tl}>
        <div className="grid" style={{ background: grid }} />
        {children}
      </div>
    </div>
  );
}

/**
 * Per take de aaneengesloten stukken maten die in de comp staan. Zo toont de
 * hoofdbaan alleen wat er klinkt, zoals een comp in elke DAW.
 */
function compRuns(own: Take[], comp: Record<string, string>) {
  const out: { take: Take; from: number; to: number }[] = [];
  for (const take of own) {
    const { from, to } = takeRange(take);
    let run: { take: Take; from: number; to: number } | null = null;
    for (let bar = from; bar <= to; bar++) {
      if (comp[String(bar)] === take.id) {
        if (run && run.to === bar - 1) run.to = bar;
        else out.push((run = { take, from: bar, to: bar }));
      } else run = null;
    }
  }
  return out;
}

/**
 * Een stuk van een opname op de tijdlijn, maat `from` tot en met `to`, met de
 * golfvorm van precies dat stuk. Maten waarvoor `dim` waar is worden gedimd.
 */
function Clip({ take, from, to, color, barW, bpm, away, dim, title, handlers, h = 0 }: {
  take: Take; from: number; to: number; color: string; barW: number; bpm: number; away: string;
  /** De hoogte van de baan; verandert die, dan wordt de golfvorm opnieuw getekend. */
  h?: number;
  dim?: (bar: number) => boolean; title?: string;
  handlers?: Pick<React.HTMLAttributes<HTMLDivElement>, "onPointerDown" | "onPointerMove" | "onPointerUp">;
}) {
  const bars = to - from + 1;
  const w = bars * barW;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [here, setHere] = useState(true);

  useEffect(() => {
    let alive = true;
    void takeIsHere(take).then((ok) => {
      if (!alive) return;
      setHere(ok);
      if (!ok) return;
      // Altijd de hele take uitlezen, dan delen alle stukken dezelfde omtrek.
      const full = Math.max(1, take.barCount);
      const buckets = Math.max(64, Math.min(8000, Math.round(full * 240)));
      void peaksFor(take.id, buckets).then((lanes) => {
        const c = canvas.current;
        if (!alive || !c || !lanes.length) return;
        // Welk deel van het bestand hier ligt: de verschuiving eraf, dan de
        // maten op het tempo waarop de opname gemaakt is.
        const dur = take.durationMs / 1000 || 1;
        const barSec = (4 * 60) / (take.bpm || bpm);
        const start = take.offsetMs / 1000 + (from - take.startBar) * barSec;
        const a = Math.max(0, start) / dur;
        const b = Math.min(1, (start + bars * barSec) / dur);
        const ctx = c.getContext("2d");
        if (!ctx) return;
        const dpr = window.devicePixelRatio || 1;
        c.width = Math.max(1, Math.round(c.clientWidth * dpr));
        c.height = Math.max(1, Math.round(c.clientHeight * dpr));
        ctx.fillStyle = "rgba(0,0,0,.62)";
        // Een baan per kanaal: stereo staat links boven en rechts onder, zodat
        // je aan het blokje ziet wat je opgenomen hebt.
        const rows = Math.min(2, lanes.length);
        const rowH = c.height / rows;
        for (let r = 0; r < rows; r++) {
          const lane = lanes[r];
          const n = lane.length;
          const mid = rowH * r + rowH / 2;
          for (let x = 0; x < c.width; x++) {
            const i = Math.floor((a + (x / c.width) * (b - a)) * n);
            const v = lane[Math.min(n - 1, Math.max(0, i))] ?? 0;
            const hh = Math.max(1, v * (rowH - 2));
            ctx.fillRect(x, mid - hh / 2, 1, hh);
          }
          if (r > 0) ctx.fillRect(0, Math.round(rowH * r), c.width, 1);
        }
      }).catch(() => {});
    });
    return () => {
      alive = false;
    };
  }, [take, from, bars, w, bpm, h]);

  return (
    <div
      className={`clip ${here ? "" : "away"} ${handlers ? "pickable" : ""}`}
      style={{ left: from * barW, width: w - 1, background: `color-mix(in srgb, ${color} 62%, #262628)` }}
      title={here ? (title ? `${take.name}. ${title}` : take.name) : `${take.name}: ${away}`}
      {...handlers}
    >
      <span className="cn" style={{ background: color }}>{take.name}</span>
      <canvas ref={canvas} />
      {dim && Array.from({ length: bars }, (_, k) => (dim(from + k) ? <span key={k} className="dim" style={{ left: k * barW, width: barW }} /> : null))}
    </div>
  );
}

/** Het Theory-paneel: het akkoord onder de cursor, uit de theoriecode. */
function Theory({ bar, barIndex, section, s, onPick, targetBars }: {
  bar?: { chord: string; key: Key }; barIndex: number; section?: string; s: StudioDict;
  onPick: (symbol: string) => void; targetBars: number;
}) {
  if (!bar) return null;
  const key = bar.key;
  const kname = `${key.tonic} ${key.mode === "major" ? s.major : s.minor}`;
  const chord = bar.chord.trim() ? parseChord(bar.chord) : null;
  const picker = (
    <>
      <Diatonic list={diatonicSymbols(key)} current={bar.chord.trim()} title={s.chordsInKey(kname)} onPick={onPick} pickTitle={s.putOn(targetBars)} />
      <Diatonic list={diatonicSymbols(key, true)} current={bar.chord.trim()} title={s.seventhChords} onPick={onPick} pickTitle={s.putOn(targetBars)} />
    </>
  );

  const head = (
    <div className="h">
      {s.bar(barIndex + 1)}{section ? ` · ${section}` : ""}
    </div>
  );

  if (!chord) {
    return (
      <div className="dbody">
        <div className="grp">{head}<div className="muted">{bar.chord.trim() ? `"${bar.chord}"` : s.noChord}</div></div>
        {picker}
      </div>
    );
  }

  const deg = analyzeChord(chord, key);
  const spelled = chordSpelling(chord);
  const roleName = (d: number) =>
    d === 1 ? s.root : d === 3 ? s.third : d === 5 ? s.fifth : d === 7 ? s.seventh :
    d === 2 ? (chord.seventh ? s.ninth : s.second) : d === 4 ? s.fourth : s.sixth;
  const roles = chord.intervals.map((iv, i) => ({ name: spelled[i], d: degreeOf(iv, chord) }));
  const v: Voicing | undefined = voicingsFor(chord, key)[0];

  // Functie: alleen waar die eenduidig is. In majeur alle zeven trappen; in
  // mineur de tonica, de subdominanten en de dominant (ook V met verhoogde terts).
  const MAJ = ["T", "P", "T", "P", "D", "T", "D"] as const;
  let fn: "T" | "P" | "D" | null = null;
  if (deg.index !== null) {
    if (key.mode === "major" && deg.diatonic) fn = MAJ[deg.index];
    if (key.mode === "minor") fn = deg.index === 0 ? "T" : deg.index === 1 || deg.index === 3 ? "P" : deg.index === 4 ? "D" : null;
  }
  const fnText = fn === "T" ? s.fnTonic : fn === "P" ? s.fnPre : fn === "D" ? s.fnDom : null;

  return (
    <div className="dbody">
      <div className="grp">
        {head}
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <span className="chordbig">{bar.chord.trim()}</span>
          <span className="num" style={{ color: "var(--ink2)" }}>{deg.numeral} {s.inKey(kname)}</span>
        </div>
        <div className="roles" style={{ marginTop: 8, gridTemplateColumns: `repeat(${Math.min(roles.length, 4)}, 1fr)` }}>
          {roles.map((r, i) => (
            <div key={i} style={{ borderTopColor: ROLE_COLOR[r.d] ?? "#8fb4ff" }}>
              <b>{r.name}</b>
              <small>{r.d} {roleName(r.d)}</small>
            </div>
          ))}
        </div>
        {fnText && <div className="muted" style={{ marginTop: 8 }}>{s.fn}: {fnText}</div>}
        {!deg.diatonic && <div className="muted" style={{ marginTop: 8 }}>{s.borrowed}</div>}
      </div>
      {v && (
        <div className="grp">
          <div className="h">{s.shape}</div>
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <DarkDiagram v={v} />
            <div className="kv num">
              <span>{s.shape}</span><span>{v.frets.map((f) => (f === null ? "x" : f)).join(f2(v))}</span>
              <span>{s.notes}</span><span>{v.frets.map((f, i) => (f === null ? null : noteName(([40, 45, 50, 55, 59, 64][i] + f) % 12, key))).filter(Boolean).join(" ")}</span>
              <span>{s.form}</span><span>{s.shapeNames[v.shape] ?? v.shape}{v.partial ? ` · ${s.triadOnly}` : ""}</span>
            </div>
          </div>
        </div>
      )}
      {picker}
    </div>
  );
}

/** Scheidingsteken in een greep: bij frets boven de 9 een streepje, anders niets. */
function f2(v: Voicing) {
  return v.frets.some((f) => f !== null && f > 9) ? "-" : "";
}

/** De akkoorden van de toonsoort als knoppen; een klik zet ze op de selectie of de cursormaat. */
function Diatonic({ list, current, title, onPick, pickTitle }: {
  list: { numeral: string; symbol: string }[]; current: string; title: string;
  onPick: (symbol: string) => void; pickTitle: string;
}) {
  return (
    <div className="grp">
      <div className="h">{title}</div>
      <div className="dchips">
        {list.map((d) => (
          <button key={d.numeral} type="button" className={d.symbol === current ? "on" : ""} title={pickTitle} onClick={() => onPick(d.symbol)}>
            {d.symbol}<small>{d.numeral}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Het invoerveld voor een akkoord in de Chords-ruler. Alleen wat de akkoordparser
 * kent mag erin (of niets, dan is de maat leeg); daaronder de akkoorden van de
 * toonsoort die beginnen met wat je typt.
 */
function ChordInput({ left, initial, typed, current, keyOf, s, onDone }: {
  left: number; initial: string; typed: boolean; current: string; keyOf: Key; s: StudioDict;
  onDone: (value: string | null, move: "close" | "next" | "prev") => void;
}) {
  const [text, setText] = useState(initial);
  const [hi, setHi] = useState(-1);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // Begonnen met een letter: verder typen. Anders staat het oude akkoord
  // geselecteerd, zodat je het in een keer vervangt.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    if (typed) el.setSelectionRange(el.value.length, el.value.length);
    else el.select();
  }, [typed]);
  const t = text.trim();
  const valid = t === "" || parseChord(t) !== null;
  const all = [...diatonicSymbols(keyOf), ...diatonicSymbols(keyOf, true)];
  const list = all.filter((d) => t !== "" && d.symbol.toLowerCase().startsWith(t.toLowerCase()) && d.symbol !== t).slice(0, 8);

  /** Wat er gezet wordt: een gekozen suggestie, anders je tekst, of bij onbekende tekst de eerste suggestie. */
  function value(): string | null {
    if (hi >= 0 && list[hi]) return list[hi].symbol;
    if (valid) return t;
    return list[0]?.symbol ?? null;
  }
  function finish(move: "close" | "next" | "prev", cancel = false) {
    if (done.current) return;
    const v = cancel ? null : value();
    if (!cancel && v === null) return; // onbekend akkoord: blijven staan
    done.current = true;
    onDone(v, move);
  }

  return (
    <div className="chedit" style={{ left }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <input
        ref={input}
        spellCheck={false}
        className={valid ? "" : "bad"}
        value={text}
        aria-label={s.chordEditHint}
        onChange={(e) => {
          setText(e.target.value);
          setHi(-1);
        }}
        onBlur={() => {
          if (done.current) return;
          if (value() === null || t === current) finish("close", true);
          else finish("close");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            finish("close");
          } else if (e.key === "Tab") {
            e.preventDefault();
            finish(e.shiftKey ? "prev" : "next");
          } else if (e.key === "Escape") {
            e.preventDefault();
            finish("close", true);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setHi((h) => Math.min(list.length - 1, h + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(-1, h - 1));
          }
        }}
      />
      {!valid && !list.length && <div className="chmsg">{s.unknownChord}</div>}
      {list.length > 0 && (
        <div className="chlist">
          {list.map((d, i) => (
            <div
              key={d.symbol}
              className={i === hi ? "on" : ""}
              onPointerDown={(e) => {
                e.preventDefault();
                done.current = true;
                onDone(d.symbol, "close");
              }}
            >
              {d.symbol}<small>{d.numeral}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Akkoordgreep op donker, hoge E rechts zoals in elk akkoorddiagram. */
function DarkDiagram({ v }: { v: Voicing }) {
  const played = v.frets.filter((f): f is number => f !== null && f > 0);
  const max = played.length ? Math.max(...played) : 4;
  const min = played.length ? Math.min(...played) : 1;
  const start = max <= 4 ? 1 : min;
  const x0 = 14, dx = 16, y0 = 18, dy = 20;
  return (
    <svg width={110} height={118} viewBox="0 0 110 118">
      {start > 1 && <text x={x0 + 5 * dx + 6} y={y0 + dy * 0.6} fontSize="10" fill="#b4b4b4">{start}</text>}
      {Array.from({ length: 5 }, (_, f) => (
        <line key={f} x1={x0} x2={x0 + 5 * dx} y1={y0 + f * dy} y2={y0 + f * dy} stroke="#8a8a8a" strokeWidth={f === 0 && start === 1 ? 3.5 : 1} />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <line key={i} x1={x0 + i * dx} x2={x0 + i * dx} y1={y0} y2={y0 + 4 * dy} stroke="#8a8a8a" strokeWidth={1} />
      ))}
      {v.barre && (
        <rect x={x0 + v.barre.from * dx - 6} y={y0 + (v.barre.fret - start + 0.5) * dy - 6} width={(v.barre.to - v.barre.from) * dx + 12} height={12} rx={6} fill="#cfcfcf" opacity={0.85} />
      )}
      {v.frets.map((f, i) => {
        const x = x0 + i * dx;
        if (f === null) return <text key={i} x={x} y={11} fontSize="11" textAnchor="middle" fill="#e4e4e4">×</text>;
        if (f === 0) return <circle key={i} cx={x} cy={8} r={4.5} fill="none" stroke="#e4e4e4" strokeWidth={1.4} />;
        return <circle key={i} cx={x} cy={y0 + (f - start + 0.5) * dy} r={6.5} fill="#e4e4e4" />;
      })}
    </svg>
  );
}
