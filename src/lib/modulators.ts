// Modulatoren (docs/modulators.md), zoals Bitwig: een LFO of envelope op een knop die automation kan (volume, pan,
// sends, de parameters van de eigen effecten). Een modulator wordt hier op één plek omgezet in dichte automation-punten
// (`withModulators`), en dat stuk gaat naar de motor (buildSpec), de export en de stems. Die lezen automation al
// precies gelijk (verify:parity), dus de modulatie klinkt overal hetzelfde. Geen React: scripts/verify-modulators.ts.

import { withVcas } from "./vca";
import { AUTO_MIN_DB, PAN, parseFx, VOLUME, valueAt, type AutoPoint, type Automation } from "./automation";
import { EFFECTS, type Effect } from "./effects";
import { FADER_MAX_DB } from "./mixer";
import type { Send } from "./sends";
import { totalBars, type SongData, type TrackSpec } from "./song";
import { timeMap, type TimeMap } from "./tempoMap";

export type LfoShape = "sine" | "triangle" | "square" | "saw" | "ramp";
export const LFO_SHAPES: LfoShape[] = ["sine", "triangle", "square", "saw", "ramp"];

export interface Modulator {
  id: string;
  /** De knop: `volume`, `pan`, `send:<id>` of `fx:<effect>:<parameter>` (zoals een automation-lijn). */
  target: string;
  kind: "lfo" | "env";
  /** LFO: één ronde per `rate` maten. Envelope: elke `rate` maten opnieuw. */
  rate: number;
  /** Hoe ver hij de knop beweegt, in de eenheid van de knop (dB, -1 tot 1, Hz ...); negatief keert om. */
  depth: number;
  /** Waar in de ronde hij op maat 0 is (0 tot 1). */
  phase?: number;
  shape?: LfoShape;
  /** Envelope: opkomen en wegsterven in ms. */
  attack?: number;
  release?: number;
  bypass?: boolean;
}

/** Zoveel punten per ronde (LFO) of per herhaling (envelope). */
export const STEPS = 64;
/** Hoogstens zoveel punten per lijn (een lang stuk met een snelle LFO krijgt grovere stappen). */
export const MAX_POINTS = 40000;

const frac = (x: number) => x - Math.floor(x);

/** De vorm van een LFO op fase `p` (0 tot 1), van -1 tot 1. */
export function lfoShape(shape: LfoShape, p: number): number {
  const x = frac(p);
  switch (shape) {
    case "triangle":
      return x < 0.25 ? 4 * x : x < 0.75 ? 2 - 4 * x : 4 * x - 4;
    case "square":
      return x < 0.5 ? 1 : -1;
    case "saw":
      return 1 - 2 * x;
    case "ramp":
      return 2 * x - 1;
    default:
      return Math.sin(2 * Math.PI * x);
  }
}

/** Wat een modulator op maat `bar` bijdraagt. */
export function modAt(m: Modulator, bar: number, map: TimeMap): number {
  const rate = Math.max(1 / 64, m.rate);
  const pos = bar / rate + (m.phase ?? 0);
  if (m.kind === "lfo") return m.depth * lfoShape(m.shape ?? "sine", pos);
  // Envelope: sinds de laatste herhaling, in seconden.
  const start = (Math.floor(pos) - (m.phase ?? 0)) * rate;
  const t = map.secBetween(Math.max(0, start), bar);
  const a = Math.max(0, (m.attack ?? 10) / 1000);
  const r = Math.max(0.001, (m.release ?? 200) / 1000);
  const v = t < a ? (a > 0 ? t / a : 1) : Math.max(0, 1 - (t - a) / r);
  return m.depth * v;
}

/** Van waar tot waar een knop mag. */
export function rangeOf(key: string, owner: { inserts?: Effect[] }): [number, number] {
  if (key === VOLUME || key.startsWith("send:")) return [AUTO_MIN_DB, FADER_MAX_DB];
  if (key === PAN) return [-1, 1];
  const f = parseFx(key);
  const e = f && owner.inserts?.find((x) => x.id === f.id);
  const p = e && EFFECTS[e.type]?.find((x) => x.key === f!.param);
  return p ? [p.min, p.max] : [-Infinity, Infinity];
}

/** De stand van een knop zonder automation. */
export function baseOf(key: string, owner: { volumeDb?: number; pan?: number; inserts?: Effect[]; sends?: Send[] }): number {
  if (key === VOLUME) return owner.volumeDb ?? 0;
  if (key === PAN) return owner.pan ?? 0;
  if (key.startsWith("send:")) return owner.sends?.find((s) => `send:${s.id}` === key)?.db ?? 0;
  const f = parseFx(key);
  const e = f && owner.inserts?.find((x) => x.id === f.id);
  if (!e || !f) return 0;
  return e.params[f.param] ?? EFFECTS[e.type]?.find((x) => x.key === f.param)?.def ?? 0;
}

/** De lijn van één knop met zijn modulatoren erin, van maat 0 tot `end`. */
export function modulatedLane(mods: readonly Modulator[], lane: AutoPoint[] | undefined, base: number, range: [number, number], end: number, map: TimeMap): AutoPoint[] {
  const live = mods.filter((m) => !m.bypass && m.depth);
  if (!live.length) return lane ?? [];
  const times = new Set<number>();
  let step = Math.min(...live.map((m) => Math.max(1 / 64, m.rate) / STEPS));
  if (end / step > MAX_POINTS) step = end / MAX_POINTS;
  for (let i = 0; i * step <= end + 1e-9; i++) times.add(Math.round(i * step * 1e9) / 1e9);
  // De herhalingen van een envelope en de top van de aanzet precies, en de punten van de lijn zelf.
  for (const m of live) {
    if (m.kind !== "env") continue;
    const rate = Math.max(1 / 64, m.rate);
    for (let k = 0; k * rate <= end; k++) {
      const at = (k - (m.phase ?? 0)) * rate;
      if (at < 0) continue;
      times.add(at);
      times.add(map.barAfter(at, Math.max(0, (m.attack ?? 10) / 1000)));
    }
  }
  for (const p of lane ?? []) if (p.at <= end) times.add(p.at);
  const [lo, hi] = range;
  return [...times].sort((a, b) => a - b).map((at) => {
    const b = lane?.length ? valueAt(lane, at) : base;
    const v = live.reduce((s, m) => s + modAt(m, at, map), b);
    return { at, v: Math.min(hi, Math.max(lo, v)) };
  });
}

function withMods(owner: TrackSpec | { volumeDb?: number; pan?: number; inserts?: Effect[]; sends?: Send[] }, mods: readonly Modulator[] | undefined, lanes: Automation | undefined, end: number, map: TimeMap): Automation | undefined {
  if (!mods?.some((m) => !m.bypass && m.depth)) return lanes;
  const out: Automation = { ...(lanes ?? {}) };
  for (const key of new Set(mods.map((m) => m.target))) {
    out[key] = modulatedLane(mods.filter((m) => m.target === key), lanes?.[key], baseOf(key, owner), rangeOf(key, owner), end, map);
  }
  return out;
}

/** Het stuk met alle modulatoren omgezet in automation. Zonder modulatoren hetzelfde object (niets te doen). */
/**
 * Automation Off (automation.ts): de lijnen van een spoor (of de master) met de stand Off klinken niet. Bewaard blijven
 * ze; alleen wat de motor, de export en de stems krijgen laat ze weg. Loopt via `withModulators`, waar elk pad dat
 * automation leest al doorheen gaat.
 */
export function autoOff(song: SongData): SongData {
  const offTracks = (song.tracks ?? []).some((t) => t.autoMode === "off" && t.automation);
  const offMaster = song.mix?.masterAutoMode === "off" && !!song.mix.masterAutomation;
  if (!offTracks && !offMaster) return song;
  const out: SongData = { ...song };
  if (offTracks)
    out.tracks = song.tracks!.map((t) => {
      if (t.autoMode !== "off" || !t.automation) return t;
      const c = { ...t };
      delete c.automation;
      return c;
    });
  if (offMaster) {
    out.mix = { ...song.mix };
    delete out.mix.masterAutomation;
  }
  return out;
}

export function withModulators(input: SongData): SongData {
  // VCA's (docs/vca.md) eerst in hun leden: dan geldt een modulator op het volume bovenop het geheel.
  const song = withVcas(autoOff(input));
  const any = (song.tracks ?? []).some((t) => t.mods?.length) || !!song.mix?.masterMods?.length;
  if (!any) return song;
  const map = timeMap(song);
  const end = totalBars(song) + 1;
  const tracks = song.tracks?.map((t) => (t.mods?.length ? { ...t, automation: withMods(t, t.mods, t.automation, end, map) } : t));
  const mix = song.mix?.masterMods?.length
    ? { ...song.mix, masterAutomation: withMods({ volumeDb: song.mix.masterDb, inserts: song.mix.masterInserts }, song.mix.masterMods, song.mix.masterAutomation, end, map) }
    : song.mix;
  return { ...song, tracks, mix };
}
