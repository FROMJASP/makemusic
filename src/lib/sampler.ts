// De sampler (docs/sampler.md), zoals Simpler en Quick Sampler: een take als instrument. Het rekenen gebeurt in de motor
// (engine/src/sampler.rs); hier de instellingen in het project en wat de motor krijgt. Geen React: scripts/verify-sampler.ts.

export type SamplerMode = "oneshot" | "classic" | "slice";
export const SAMPLER_MODES: SamplerMode[] = ["oneshot", "classic", "slice"];
/** De eerste noot van slice-stand (36, C2 bij C4 = 60; Simpler noemt hem C1). */
export const SLICE_BASE = 36;

export interface SamplerInstrument {
  type: "sampler";
  /** De take met het geluid. */
  take: string;
  /** Naam om te tonen (de take of het bestand). */
  name?: string;
  mode: SamplerMode;
  /** Op welke noot de sample op zijn eigen toonhoogte klinkt (classic). */
  root?: number;
  /** Seconden in de take; zonder `end` tot het eind. */
  start?: number;
  end?: number;
  loop?: { on: boolean; start: number; end: number };
  /** ms, ms, 0 tot 1, ms. */
  adsr?: { a: number; d: number; s: number; r: number };
  /** Laagdoorlaat in Hz (20000 is uit) en resonantie 0 tot 1. */
  filter?: { cutoff: number; res: number };
  /** dB. */
  gain?: number;
  /** Begin van elk stukje (seconden in de take). */
  slices?: number[];
}

export const DEFAULT_ADSR = { a: 5, d: 200, s: 1, r: 120 };
export const OPEN = 20000;

export const newSampler = (take: string, name?: string): SamplerInstrument => ({ type: "sampler", take, ...(name ? { name } : {}), mode: "classic", root: 60 });

const num = (x: unknown, lo: number, hi: number, def: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : def);

/** Een sampler uit het project, met waarden binnen hun grenzen (oud, kapot of met de hand gemaakt). Null zonder take. */
export function cleanSampler(x: unknown): SamplerInstrument | null {
  if (!x || typeof x !== "object") return null;
  const s = x as Record<string, unknown>;
  if (s.type !== "sampler" || typeof s.take !== "string" || !s.take) return null;
  const mode = SAMPLER_MODES.includes(s.mode as SamplerMode) ? (s.mode as SamplerMode) : "classic";
  const out: SamplerInstrument = { type: "sampler", take: s.take, mode, root: Math.round(num(s.root, 0, 127, 60)) };
  if (typeof s.name === "string") out.name = s.name;
  const start = num(s.start, 0, 1e6, 0);
  if (start > 0) out.start = start;
  if (typeof s.end === "number" && s.end > start) out.end = num(s.end, start, 1e6, start);
  const l = s.loop as Record<string, unknown> | undefined;
  if (l && typeof l === "object") {
    const ls = num(l.start, 0, 1e6, 0);
    const le = num(l.end, ls, 1e6, ls);
    out.loop = { on: !!l.on, start: ls, end: le };
  }
  const a = s.adsr as Record<string, unknown> | undefined;
  if (a && typeof a === "object") out.adsr = { a: num(a.a, 0, 10000, DEFAULT_ADSR.a), d: num(a.d, 0, 20000, DEFAULT_ADSR.d), s: num(a.s, 0, 1, DEFAULT_ADSR.s), r: num(a.r, 0, 20000, DEFAULT_ADSR.r) };
  const f = s.filter as Record<string, unknown> | undefined;
  if (f && typeof f === "object") out.filter = { cutoff: num(f.cutoff, 20, OPEN, OPEN), res: num(f.res, 0, 1, 0) };
  if (typeof s.gain === "number") out.gain = num(s.gain, -60, 24, 0);
  if (Array.isArray(s.slices)) {
    const sl = [...new Set(s.slices.filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0))].sort((p, q) => p - q).slice(0, 128);
    if (sl.length) out.slices = sl;
  }
  return out;
}

/** Wat de motor krijgt (`InstrumentSpec::Sampler`, tijden in seconden). */
export function samplerSpec(i: SamplerInstrument) {
  const adsr = i.adsr ?? DEFAULT_ADSR;
  return {
    type: "sampler" as const,
    takeId: i.take,
    mode: i.mode,
    root: i.root ?? 60,
    start: i.start ?? 0,
    end: i.end ?? 0,
    loopOn: !!i.loop?.on,
    loopStart: i.loop?.start ?? 0,
    loopEnd: i.loop?.end ?? 0,
    attack: adsr.a / 1000,
    decay: adsr.d / 1000,
    sustain: adsr.s,
    release: adsr.r / 1000,
    cutoff: i.filter?.cutoff ?? OPEN,
    res: i.filter?.res ?? 0,
    gainDb: i.gain ?? 0,
    slices: i.slices ?? [],
  };
}

/** Het stukje bij een noot in slice-stand, of null. */
export const sliceOf = (pitch: number, slices: number): number | null => {
  const k = Math.round(pitch) - SLICE_BASE;
  return k >= 0 && k < slices ? k : null;
};

/** Noot-naam voor de root (C4 = 60). */
export const noteName = (p: number) => ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);

/**
 * Stukjes uit de aanslagen van de motor: de sterkste binnen start..eind, hoogstens `max`, minstens `gap` seconden uit
 * elkaar, op volgorde; het eerste stukje begint altijd bij start.
 */
export function slicesFrom(times: ArrayLike<number>, strengths: ArrayLike<number>, start: number, end: number, max = 16, gap = 0.05): number[] {
  const cand: { t: number; s: number }[] = [];
  for (let i = 0; i < times.length; i++) if (times[i] > start + gap && times[i] < end - gap) cand.push({ t: times[i], s: strengths[i] ?? 0 });
  cand.sort((a, b) => b.s - a.s || a.t - b.t);
  const out = [start];
  for (const c of cand) {
    if (out.length >= max) break;
    if (out.every((x) => Math.abs(x - c.t) >= gap)) out.push(c.t);
  }
  return out.sort((a, b) => a - b).map((x) => Math.round(x * 1e6) / 1e6);
}
