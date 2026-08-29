"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Song } from "@/db/schema";
import { Key as MusicKey } from "@/lib/theory";
import { sameKey } from "@/lib/quest";
import {
  SongData,
  Section,
  bars as makeBars,
  sectionKey,
  emptySong,
  totalBars,
  sectionOffset,
  flatBars,
} from "@/lib/song";
import { checkAll, Constraint, keyPalette } from "@/lib/constraints";
import { HoverCard } from "./HoverCard";
import { useT } from "@/i18n/client";
import {
  parseChord,
  analyzeChord,
  KEY_CHOICES,
  Key,
  Mode,
  transposeChord,
} from "@/lib/theory";
import { triadShape, Inversion, StringSet, STRING_SETS_ORDER } from "@/lib/fretboard";
import { TriadDiagram } from "./TriadDiagram";
import { ChordPalette } from "./ChordPalette";
import { KeyShapes } from "./KeyShapes";
import { SpiritLive } from "./SpiritStage";
import { SpiritSpec } from "@/content/keys";
import Link from "next/link";
import { VoicingCard } from "./VoicingCard";
import { upsertSong, deleteSong } from "@/app/actions";
import { playBars, Transport } from "@/lib/audio";
import { useRecorder, Recording } from "@/lib/useRecorder";
import { RecordBar } from "./RecordBar";
import { CompLanes } from "./CompLanes";
import { CompTransport, forgetTake, playComp, slicesFrom, takeRange } from "@/lib/comp";
import { Take } from "@/db/schema";

/** Een lege schets slaan we niet op, anders vervuilt elk bezoek de lijst. */
function isBlank(title: string, data: SongData): boolean {
  const hasChord = data.sections.some((s) => s.bars.some((b) => b.chord.trim()));
  return !hasChord && !data.reflection?.trim() && !title.trim();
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
  takes,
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
  const [metronome, setMetronome] = useState(true);
  const [chordsAlong, setChordsAlong] = useState(true);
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

  useEffect(() => () => transport.current?.stop(), []);

  function setLoop(range: { from: number; to: number } | null) {
    update((d) => void (d.loop = range));
  }

  // Opnemen loopt mee met het afspelen: je hoort je akkoorden en de klik terwijl
  // je speelt, en de opname begint op hetzelfde moment.
  const rec = useRecorder();
  const [recording, setRecording] = useState(false);
  const songIdRef = useRef(songId);
  useEffect(() => {
    songIdRef.current = songId;
  }, [songId]);
  /** De ronde die nu loopt. Min één betekent: we tellen nog af. */
  const lapRef = useRef(-1);
  const rangeRef = useRef({ from: 0, count: 0 });
  const takeNoRef = useRef(0);
  const loopingRef = useRef(false);

  async function uploadTake(result: Recording, round: number) {
    const id = songIdRef.current;
    if (!id) return;
    takeNoRef.current += 1;
    const inLoop = loopingRef.current;

    const form = new FormData();
    form.set("songId", id);
    form.set(
      "name",
      inLoop ? t.takeLapName(takeNoRef.current, round) : t.takeName(takeNoRef.current),
    );
    form.set("durationMs", String(Math.round(result.ms)));
    form.set("startBar", String(rangeRef.current.from));
    form.set("barCount", String(rangeRef.current.count));
    form.set("bpm", String(bpm));
    form.set("lap", String(inLoop ? round : 0));
    form.set("audio", result.blob, "take.webm");
    await fetch("/api/takes", { method: "POST", body: form });
    router.refresh();
  }

  /**
   * Bij elke ronde knippen we de opname door. De eerste knip gooit het aftellen
   * weg; daarna levert elke knip de ronde op die net klaar is.
   */
  async function onLap(lap: number) {
    const previous = await rec.cut();
    const finishing = lapRef.current;
    lapRef.current = lap;
    if (finishing < 0 || !previous) return;
    await uploadTake(previous, finishing + 1);
  }

  async function startRecording() {
    const id = songIdRef.current ?? (await upsertSong(null, challengeId, title.trim() || t.untitled, data));
    if (!songIdRef.current) {
      songIdRef.current = id;
      setSongId(id);
      router.refresh();
    }
    if (!rec.start()) return;
    lapRef.current = -1;
    takeNoRef.current = takes.length;
    setRecording(true);
    await play(undefined, true);
  }

  async function stopRecording() {
    setRecording(false);
    stop();
    const result = await rec.stop();
    const finishing = lapRef.current;
    lapRef.current = -1;
    // Alleen afgeteld en toen gestopt: daar zit geen spel in.
    if (!result || finishing < 0) return;
    await uploadTake(result, finishing + 1);
  }

  async function removeTake(id: string) {
    forgetTake(id);
    update((d) => {
      if (!d.comp) return;
      for (const [bar, takeId] of Object.entries(d.comp)) if (takeId === id) delete d.comp[bar];
    });
    await fetch(`/api/takes/${id}`, { method: "DELETE" });
    router.refresh();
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

    const slice = flat.slice(from, to + 1);
    if (!slice.some((b) => b.chord.trim())) return;

    const looping = fromSection === undefined && !!loop;
    loopingRef.current = looping;
    rangeRef.current = { from, count: slice.length };

    transport.current = await playBars(
      slice,
      {
        bpm,
        metronome,
        countIn: true,
        loop: looping ? { times: null } : null,
        chords: chordsAlong,
      },
      {
        onBar: (i) => setPlayingAt(i === null ? null : i < 0 ? -1 : from + i),
        onLap: forRecording ? (lap) => void onLap(lap) : undefined,
      },
    );
  }

  // Samenstellen: welk maatbereik laten we zien, en wat klinkt er nu.
  const compRange = useMemo(() => {
    if (loop) return loop;
    if (!takes.length) return { from: 0, to: Math.max(0, total - 1) };
    let from = total;
    let to = 0;
    for (const take of takes) {
      const range = takeRange(take);
      from = Math.min(from, range.from);
      to = Math.max(to, range.to);
    }
    return { from: Math.max(0, Math.min(from, total - 1)), to: Math.min(total - 1, Math.max(to, 0)) };
  }, [loop, takes, total]);

  const comp = data.comp ?? {};
  const [compAt, setCompAt] = useState<number | null>(null);
  const [compPlaying, setCompPlaying] = useState(false);
  const compTransport = useRef<CompTransport | null>(null);

  useEffect(() => () => compTransport.current?.stop(), []);

  async function playTheComp() {
    stopComp();
    stop();
    const slices = slicesFrom(comp, takes, compRange.from, compRange.to);
    compTransport.current = await playComp(slices, (bar) => {
      setCompAt(bar);
      if (bar === null) setCompPlaying(false);
    });
    setCompPlaying(compTransport.current !== null);
  }

  function stopComp() {
    compTransport.current?.stop();
    compTransport.current = null;
    setCompAt(null);
    setCompPlaying(false);
  }

  function pickForBar(bar: number, takeId: string | null) {
    update((d) => {
      const next = { ...(d.comp ?? {}) };
      if (takeId) next[String(bar)] = takeId;
      else delete next[String(bar)];
      d.comp = next;
    });
  }

  /** Alle maten die deze opname beslaat in één keer aan haar toewijzen. */
  function fillWithTake(takeId: string) {
    const take = takes.find((x) => x.id === takeId);
    if (!take) return;
    const range = takeRange(take);
    update((d) => {
      const next = { ...(d.comp ?? {}) };
      for (let bar = Math.max(range.from, compRange.from); bar <= Math.min(range.to, compRange.to); bar++) {
        next[String(bar)] = takeId;
      }
      d.comp = next;
    });
  }

  function stop() {
    transport.current?.stop();
    transport.current = null;
    setPlayingAt(null);
  }

  function update(fn: (draft: SongData) => void) {
    setData((prev) => {
      const next = structuredClone(prev) as SongData;
      fn(next);
      return next;
    });
  }

  function moveBar(from: { s: number; b: number }, to: { s: number; b: number }) {
    if (from.s === to.s && from.b === to.b) return;
    update((d) => {
      const [moved] = d.sections[from.s].bars.splice(from.b, 1);
      d.sections[to.s].bars.splice(to.b, 0, moved);
    });
  }

  return (
    <div className="flex h-full min-h-0 gap-3 px-4 pb-4 sm:px-7">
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

      {/* Midden: het stuk zelf. Dit is waar je werkt, dus dit krijgt de ruimte. */}
      <section className="panel min-w-0 flex-1 overflow-y-auto p-6">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="display w-full border-b-2 border-dotted border-[var(--ink-3)] bg-transparent pb-1 text-[24px] outline-none focus:border-[var(--sage-deep)]"
          placeholder={t.untitled}
        />
        <div className="mt-2 flex items-baseline gap-2 text-[13px] text-[var(--ink-2)]">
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
                  for (const b of s.bars) if (b.chord) b.chord = transposeChord(b.chord, from, key);
                }
              })
            }
          />
        </div>

        {/* Transport: horen wat je hebt opgeschreven. */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            onClick={() => (playingAt === null ? void play() : stop())}
            className={`slot ${playingAt !== null ? "slot-active" : ""} flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-bold`}
          >
            {playingAt === null ? "▶" : "■"} {playingAt === null ? t.play : t.stop}
          </button>

          <span className="slot flex items-center gap-2 px-3 py-1.5 text-[12px] font-bold">
            {t.tempo}
            <input
              type="range"
              min={50}
              max={180}
              value={bpm}
              onChange={(e) => update((d) => void (d.bpm = Number(e.target.value)))}
              className="w-24 accent-[var(--sage-deep)]"
            />
            <span className="w-8 tabular-nums text-[var(--ink-2)]">{bpm}</span>
          </span>

          <button
            onClick={() => setMetronome((v) => !v)}
            className={`slot ${metronome ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
          >
            {t.metronome}
          </button>

          <button
            onClick={() => setChordsAlong((v) => !v)}
            className={`slot ${chordsAlong ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
          >
            {t.chordsAlong}
          </button>

          {/* De lus. Aanzetten pakt het hele stuk; daarna knijp je hem bij de
              maten of bij een deel in tot wat je echt wil oefenen. */}
          <span className={`slot ${loop ? "slot-active" : ""} flex items-center gap-2 px-3 py-1.5 text-[12px] font-bold`}>
            <button
              onClick={() => setLoop(loop ? null : { from: 0, to: Math.max(0, total - 1) })}
              className="flex items-center gap-1.5"
            >
              ⟲ {loop ? t.loop : t.loopOff}
            </button>
            {loop && (
              <>
                <span className="text-[var(--ink-2)]">
                  {loop.from === 0 && loop.to === total - 1
                    ? t.loopWhole
                    : t.loopBars(loop.from + 1, loop.to + 1)}
                </span>
                <button
                  onClick={() => setLoop(null)}
                  title={t.loopOff}
                  className="text-[var(--ink-3)] hover:text-[var(--rust)]"
                >
                  ×
                </button>
              </>
            )}
          </span>
        </div>

        <RecordBar
          devices={rec.devices}
          deviceId={rec.deviceId}
          channel={rec.channel}
          channels={rec.channels}
          armed={rec.armed}
          onArm={() => void rec.arm()}
          onDisarm={rec.disarm}
          level={rec.level}
          error={rec.error}
          recording={recording}
          onRecord={() => void startRecording()}
          onStopRecord={() => void stopRecording()}
          takes={takes}
          onDeleteTake={(id) => void removeTake(id)}
          loopLabel={
            loop
              ? `${t.loop} · ${
                  loop.from === 0 && loop.to === total - 1
                    ? t.loopWhole
                    : t.loopBars(loop.from + 1, loop.to + 1)
                } · ${t.loopHint}`
              : null
          }
          disabledReason={
            data.sections.some((sec) => sec.bars.some((b) => b.chord.trim())) ? null : t.saveFirst
          }
        />

        {takes.length > 0 && (
          <CompLanes
            takes={takes}
            comp={comp}
            from={compRange.from}
            to={compRange.to}
            playingBar={compAt}
            playing={compPlaying}
            onPlay={() => void playTheComp()}
            onStop={stopComp}
            onPick={pickForBar}
            onFill={fillWithTake}
            onClear={() => update((d) => void (d.comp = {}))}
            onDeleteTake={(id) => void removeTake(id)}
          />
        )}

        <div className="mt-6 space-y-9">
          {data.sections.map((section, si) => (
            <SectionEditor
              key={section.id}
              section={section}
              song={data}
              sectionIndex={si}
              questKeys={keys}
              barOffset={data.sections.slice(0, si).reduce((n, x) => n + x.bars.length, 0)}
              playingAt={playingAt}
              loop={loop}
              onSetLoop={setLoop}
              onPlay={() => void play(si)}
              onMoveBar={moveBar}
              onChange={(fn) => update((d) => fn(d.sections[si]))}
              onRemove={
                data.sections.length > 1
                  ? () => update((d) => void d.sections.splice(si, 1))
                  : undefined
              }
            />
          ))}
        </div>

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
          className="slot mt-5 px-3.5 py-2 text-[13px] font-bold text-[var(--ink-2)]"
        >
          + {t.addPart}
        </button>

        <div className="mt-10">
          <h3 className="label mb-2">{t.reflection}</h3>
          <textarea
            value={data.reflection ?? ""}
            onChange={(e) => update((d) => void (d.reflection = e.target.value))}
            rows={3}
            placeholder={t.reflectionHint}
            className="panel-soft w-full resize-none p-3 text-[14px] leading-relaxed outline-none"
          />
        </div>
      </section>

      {/* Rechts: de akkoorden om te pakken, dicht bij het raster. */}
      <aside className="panel hidden w-[21rem] shrink-0 space-y-3 overflow-y-auto p-4 xl:block">
        <ChordPalette songKey={data.key} />
        <KeyShapes songKey={data.key} />
      </aside>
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

function SectionEditor({
  section,
  song,
  sectionIndex,
  questKeys,
  barOffset,
  playingAt,
  loop,
  onSetLoop,
  onPlay,
  onMoveBar,
  onChange,
  onRemove,
}: {
  section: Section;
  song: SongData;
  sectionIndex: number;
  questKeys: MusicKey[];
  barOffset: number;
  playingAt: number | null;
  loop: { from: number; to: number } | null;
  onSetLoop: (range: { from: number; to: number } | null) => void;
  onPlay: () => void;
  onMoveBar: (from: { s: number; b: number }, to: { s: number; b: number }) => void;
  onChange: (fn: (s: Section) => void) => void;
  onRemove?: () => void;
}) {
  const { t } = useT();
  const key = sectionKey(song, section);

  // Vier maten per systeem, zoals op een notenbalk.
  const systems: number[][] = [];
  for (let i = 0; i < section.bars.length; i += 4) {
    systems.push(section.bars.map((_, k) => k).slice(i, i + 4));
  }

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <input
          value={section.name}
          onChange={(e) => onChange((s) => void (s.name = e.target.value))}
          className="display bg-transparent text-[16px] outline-none"
          size={Math.max(section.name.length, 6)}
        />
        {/* Alleen quests met twee metgezellen laten een deel van toonsoort
            wisselen, en dan alleen naar een van die twee. Anders kun je met dit
            vinkje je eigen opdracht kapotmaken. */}
        {questKeys.length > 1 && (
          <span className="flex items-center gap-1.5 text-[12px] text-[var(--ink-3)]">
            {t.partInKey}
            {questKeys.map((k, i) => {
              const active = i === 0 ? !section.key : !!section.key && sameKey(section.key, k);
              return (
                <button
                  key={i}
                  onClick={() => onChange((s) => void (s.key = i === 0 ? null : { ...k }))}
                  className={`slot ${active ? "slot-active" : ""} px-2 py-0.5 text-[11px] font-bold`}
                >
                  {k.tonic}
                  {k.mode === "minor" ? "m" : ""}
                </button>
              );
            })}
          </span>
        )}
        <span className="ml-auto flex gap-3 text-[12px] font-bold text-[var(--ink-3)]">
          <button onClick={onPlay} className="hover:text-[var(--ink)]">
            ▶ {t.playPart}
          </button>
          <button
            onClick={() =>
              onSetLoop({ from: barOffset, to: barOffset + section.bars.length - 1 })
            }
            className={`hover:text-[var(--ink)] ${
              loop && loop.from === barOffset && loop.to === barOffset + section.bars.length - 1
                ? "text-[var(--sage-deep)]"
                : ""
            }`}
          >
            ⟲ {t.loopThisPart}
          </button>
          <button
            onClick={() => onChange((s) => void s.bars.push(...makeBars(4)))}
            className="hover:text-[var(--ink)]"
          >
            {t.addBars}
          </button>
          {onRemove && (
            <button onClick={onRemove} className="hover:text-[var(--rust)]">
              {t.removePart}
            </button>
          )}
        </span>
      </div>

      <div className="space-y-3">
        {systems.map((indices, si) => (
          <div
            key={si}
            className="system grid grid-cols-4"
          >
            {indices.map((bi) => (
              <BarCell
                key={bi}
                bar={section.bars[bi]}
                songKey={key}
                playing={playingAt === barOffset + bi}
                index={bi}
                flatIndex={barOffset + bi}
                loop={loop}
                onSetLoop={onSetLoop}
                sectionIndex={sectionIndex}
                onMoveBar={onMoveBar}
                onChange={(fn) => onChange((s) => fn(s.bars[bi]))}
                onRemove={() => onChange((s) => void s.bars.splice(bi, 1))}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="mt-2.5">
        <label className="label mb-1 block">{t.lyrics}</label>
        <textarea
          value={section.lyrics ?? ""}
          onChange={(e) => onChange((s) => void (s.lyrics = e.target.value))}
          rows={3}
          placeholder={t.lyricsHint}
          className="panel-soft w-full resize-y p-3 text-[14px] leading-[1.7] outline-none"
        />
      </div>
    </section>
  );
}

type BarValue = { chord: string; triad?: { inversion: Inversion; stringSet: StringSet } | null };

function BarCell({
  bar,
  songKey,
  playing,
  index,
  flatIndex,
  loop,
  onSetLoop,
  sectionIndex,
  onMoveBar,
  onChange,
  onRemove,
}: {
  bar: BarValue;
  songKey: Key;
  playing: boolean;
  index: number;
  /** De plek van deze maat in het hele stuk; daar rekent de lus mee. */
  flatIndex: number;
  loop: { from: number; to: number } | null;
  onSetLoop: (range: { from: number; to: number } | null) => void;
  sectionIndex: number;
  onMoveBar: (from: { s: number; b: number }, to: { s: number; b: number }) => void;
  onChange: (fn: (b: BarValue) => void) => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  const [over, setOver] = useState(false);
  const [peek, setPeek] = useState(false);
  // Erover gaan opent de kiezer; slepen en typen blijven ook gewoon werken.
  const [picking, setPicking] = useState<DOMRect | null>(null);
  // Kleine vertraging bij het sluiten, anders valt de kiezer weg zodra je met
  // de muis het gaatje tussen maat en kaartje oversteekt.
  const closeTimer = useRef<number | null>(null);

  function openPicker(rect: DOMRect) {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    setPicking(rect);
  }
  function closeSoon() {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setPicking(null), 160);
  }
  useEffect(() => () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
  }, []);
  const chord = parseChord(bar.chord);
  const inLoop = !!loop && flatIndex >= loop.from && flatIndex <= loop.to;
  const palette = keyPalette(songKey);
  const degree = chord ? analyzeChord(chord, songKey) : null;
  const shape =
    chord && bar.triad ? triadShape(chord, bar.triad.inversion, bar.triad.stringSet, songKey) : null;

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setOver(false);
    const symbol = e.dataTransfer.getData("text/chord");
    if (symbol) {
      onChange((b) => void (b.chord = symbol));
      return;
    }
    const moved = e.dataTransfer.getData("text/bar");
    if (moved) onMoveBar(JSON.parse(moved), { s: sectionIndex, b: index });
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={handleDrop}
      onMouseEnter={(e) => openPicker(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={closeSoon}
      onClick={(e) => {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "BUTTON" || tag === "SELECT" || tag === "OPTION") return;
        openPicker(e.currentTarget.getBoundingClientRect());
      }}
      className={`group barline relative min-h-[74px] cursor-pointer px-2 py-2 transition-colors ${
        over
          ? "bg-[color-mix(in_srgb,var(--sage)_45%,transparent)]"
          : playing
            ? "bg-[color-mix(in_srgb,var(--gold)_38%,transparent)]"
            : inLoop
              ? "bg-[color-mix(in_srgb,var(--sage)_16%,transparent)]"
              : ""
      }`}
    >
      {/* De lus als een streep boven de maten die meedoen, met een haakje aan
          het begin en aan het eind. */}
      {inLoop && (
        <span
          aria-hidden
          className={`absolute -top-px left-0 right-0 h-[3px] bg-[var(--sage-deep)] ${
            loop!.from === flatIndex ? "rounded-l-full" : ""
          } ${loop!.to === flatIndex ? "rounded-r-full" : ""}`}
          style={{
            left: loop!.from === flatIndex ? "3px" : 0,
            right: loop!.to === flatIndex ? "3px" : 0,
          }}
        />
      )}
      <span
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/bar", JSON.stringify({ s: sectionIndex, b: index }));
          e.dataTransfer.effectAllowed = "move";
        }}
        title={t.dragToReorder}
        className="absolute left-1 top-0.5 cursor-grab text-[11px] leading-none text-[var(--ink-3)] opacity-0 transition group-hover:opacity-100 active:cursor-grabbing"
      >
        ⠿
      </span>
      <button
        onClick={onRemove}
        title={t.removeBar}
        className="absolute right-1 top-0.5 text-[12px] leading-none text-[var(--ink-3)] opacity-0 transition hover:text-[var(--rust)] group-hover:opacity-100"
      >
        ×
      </button>

      <input
        value={bar.chord}
        onChange={(e) => onChange((b) => void (b.chord = e.target.value))}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onFocus={(e) => openPicker(e.currentTarget.parentElement!.getBoundingClientRect())}
        placeholder="·"
        className="display w-full bg-transparent text-center text-[18px] outline-none placeholder:text-[var(--ink-3)]"
      />

      <div
        className="relative mt-0.5 text-center"
        onMouseEnter={() => setPeek(true)}
        onMouseLeave={() => setPeek(false)}
      >
        {degree ? (
          <span
            className={`cursor-help text-[12px] ${
              degree.diatonic ? "text-[var(--ink-2)]" : "text-[var(--rust)]"
            }`}
          >
            {degree.numeral}
          </span>
        ) : (
          <span className="text-[12px] text-transparent">·</span>
        )}
        {peek && chord && (
          <div className="absolute left-1/2 top-full z-30 -translate-x-1/2 pt-1">
            <VoicingCard
              symbol={bar.chord}
              songKey={songKey}
              stringSet={bar.triad?.stringSet ?? "1-3"}
            />
          </div>
        )}
      </div>

      <HoverCard anchor={picking} place="below" width={236} interactive>
        {/* Een portal bubbelt door de React-boom, dus zonder dit opent de klik
            op een akkoord de kiezer meteen weer via de maat eronder. */}
        <div
          className="panel-soft p-2.5"
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => picking && openPicker(picking)}
          onMouseLeave={closeSoon}
        >
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="label">{t.pickChord}</span>
            <button
              onClick={() => {
                onChange((b) => void (b.chord = ""));
                setPicking(null);
              }}
              className="text-[11px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]"
            >
              {t.clearBar}
            </button>
          </div>
          <div className="mb-2 flex items-baseline gap-2 text-[11px] font-bold text-[var(--ink-3)]">
            <span>⟲</span>
            <button
              onClick={() =>
                onSetLoop({ from: flatIndex, to: Math.max(flatIndex, loop?.to ?? flatIndex) })
              }
              className="hover:text-[var(--ink)]"
            >
              {t.loopFromHere}
            </button>
            <button
              onClick={() =>
                onSetLoop({ from: Math.min(flatIndex, loop?.from ?? flatIndex), to: flatIndex })
              }
              className="hover:text-[var(--ink)]"
            >
              {t.loopToHere}
            </button>
          </div>
          <ol className="grid grid-cols-4 gap-1.5">
            {palette.map((p, i) => (
              <li key={p.numeral}>
                <button
                  onClick={() => {
                    onChange((b) => void (b.chord = p.symbol));
                    closeSoon();
                  }}
                  className={`slot ${
                    bar.chord === p.symbol ? "slot-active" : ""
                  } flex w-full flex-col items-center py-1`}
                >
                  <span className="text-[9px] font-bold leading-none text-[var(--ink-3)]">
                    {i + 1}
                  </span>
                  <span className="display text-[13px] leading-none">{p.symbol}</span>
                  <span className="text-[9px] font-bold leading-none text-[var(--ink-2)]">
                    {p.numeral}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </HoverCard>

      {chord && (
        <div className="mt-1.5">
          {bar.triad ? (
            <div className="flex items-start justify-center gap-1.5">
              <TriadDiagram shape={shape} />
              <div className="flex min-w-0 flex-col gap-1 pt-1">
                <select
                  value={bar.triad.inversion}
                  onChange={(e) =>
                    onChange((b) => void (b.triad!.inversion = Number(e.target.value) as Inversion))
                  }
                  className="text-[10.5px]"
                >
                  {([0, 1, 2] as Inversion[]).map((i) => (
                    <option key={i} value={i}>{[t.rootPosition, t.firstInversion, t.secondInversion][i]}</option>
                  ))}
                </select>
                <select
                  value={bar.triad.stringSet}
                  onChange={(e) =>
                    onChange((b) => void (b.triad!.stringSet = e.target.value as StringSet))
                  }
                  className="text-[10.5px]"
                >
                  {STRING_SETS_ORDER.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <button
                  onClick={() => onChange((b) => void (b.triad = null))}
                  className="text-left text-[10.5px] text-[var(--ink-3)] hover:text-[var(--rust)]"
                >
                  {t.remove}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => onChange((b) => void (b.triad = { inversion: 0, stringSet: "1-3" }))}
              className="w-full text-[11px] font-bold text-[var(--ink-3)] opacity-0 transition hover:text-[var(--ink)] group-hover:opacity-100"
            >
              {t.secondVoice}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
