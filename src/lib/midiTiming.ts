// Timing in de piano roll (stap 4 van docs/pianoroll.md): kwantiseren met sterkte, swing, alleen het begin of
// ook het eind en een drempel (wat al dichtbij ligt blijft staan), humanize, en groove: de timing van een ander
// blok of van de aanslagen van een audiospoor overnemen. Geen React; het rekenwerk staat in
// scripts/verify-miditiming.ts.
//
// Tijden zijn tellen (kwartnoten) in het blok. `base` is de tel van het stuk waar tel nul van het blok valt, zodat
// swing en groove op de echte tellen van het stuk vallen en niet op die van het blok.

import type { Note } from "./midi";

export interface QuantizeSet {
  /** Hoe ver een noot naar het raster gaat, 0 tot 100 (zonder: 100). */
  strength?: number;
  /** Swing op elke tweede rasterstap, 0 (recht) tot 100 (triool). */
  swing?: number;
  /** Alleen het begin (de lengte blijft), of begin en eind (zonder: allebei, zoals Q altijd deed). */
  ends?: "start" | "both";
  /** Een noot binnen zoveel procent van een rasterstap van zijn plek blijft staan. */
  safe?: number;
  /** Kwantiseren tijdens opnemen (input quantize). */
  input?: boolean;
}

export const STRENGTHS = [100, 75, 50, 25];
export const SWINGS = [0, 25, 50, 75, 100];
export const SAFES = [0, 10, 25];
/** De kortste noot na kwantiseren of humanize. */
export const MIN_NOTE = 1 / 64;

export function cleanQuantize(x: unknown): QuantizeSet {
  const q = (x ?? {}) as QuantizeSet;
  const pct = (v: unknown, max = 100) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : undefined);
  const out: QuantizeSet = {};
  const st = pct(q.strength);
  if (st !== undefined && st !== 100) out.strength = st;
  const sw = pct(q.swing);
  if (sw) out.swing = sw;
  if (q.ends === "start") out.ends = "start";
  const sf = pct(q.safe, 50);
  if (sf) out.safe = sf;
  if (q.input) out.input = true;
  return out;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Waar rasterstap `k` ligt (in tellen van het stuk): de oneven stappen schuiven op met de swing. */
export function slotAt(k: number, step: number, swing = 0): number {
  return k * step + (mod(k, 2) === 1 ? ((swing / 100) * step) / 3 : 0);
}

/** De dichtstbijzijnde rasterstap bij tel `t` (met swing). */
export function nearestSlot(t: number, step: number, swing = 0): number {
  const k = Math.round(t / step);
  let best = k;
  for (const c of [k - 1, k + 1]) if (Math.abs(slotAt(c, step, swing) - t) < Math.abs(slotAt(best, step, swing) - t) - 1e-12) best = c;
  return best;
}

/** Een tijd naar het raster, met sterkte en drempel. */
function toGrid(t: number, step: number, q: QuantizeSet, base: number): number {
  const target = slotAt(nearestSlot(t + base, step, q.swing ?? 0), step, q.swing ?? 0) - base;
  const d = target - t;
  if (Math.abs(d) <= ((q.safe ?? 0) / 100) * step + 1e-12) return t;
  return t + d * ((q.strength ?? 100) / 100);
}

/** Noten kwantiseren (alleen `ids`, anders alle). Zonder instellingen precies het oude Q: begin en eind hard op het raster. */
export function quantizeNotes(notes: Note[], step: number, q: QuantizeSet = {}, ids?: ReadonlySet<string>, base = 0): Note[] {
  if (!(step > 0)) return notes;
  return notes.map((n) => {
    if (ids && !ids.has(n.id)) return n;
    const s = Math.max(0, toGrid(n.start, step, q, base));
    if (q.ends === "start") return s === n.start ? n : { ...n, start: s };
    // Het eind: op het raster (zonder swing), en bij harde kwantisering minstens één stap lang, zoals vroeger.
    const end = n.start + n.length;
    const hard = (q.strength ?? 100) >= 100 && !q.safe;
    const e0 = toGrid(end, step, { ...q, swing: 0 }, base);
    const e = Math.max(s + (hard ? step : MIN_NOTE), e0);
    return { ...n, start: s, length: e - s };
  });
}

// ---------------------------------------------------------------- humanize

export interface HumanizeSet {
  /** Hoeveel tellen een noot hooguit verschuift. */
  time: number;
  /** Hoeveel de aanslag hooguit verandert. */
  vel: number;
  /** Hoeveel de lengte hooguit verandert, als deel (0,1 is 10%). */
  len: number;
}
export const HUMANIZE: Record<"light" | "medium" | "strong", HumanizeSet> = {
  light: { time: 1 / 96, vel: 5, len: 0.05 },
  medium: { time: 1 / 48, vel: 10, len: 0.1 },
  strong: { time: 1 / 24, vel: 20, len: 0.2 },
};

/** Willekeur op tijd, aanslag en lengte. `rnd` geeft -1 tot 1 (te vervangen voor de controles). */
export function humanizeNotes(notes: Note[], h: HumanizeSet, ids?: ReadonlySet<string>, rnd: () => number = () => Math.random() * 2 - 1): Note[] {
  return notes.map((n) => {
    if (ids && !ids.has(n.id)) return n;
    const start = Math.max(0, n.start + rnd() * h.time);
    const vel = Math.max(1, Math.min(127, Math.round(n.vel + rnd() * h.vel)));
    const length = Math.max(MIN_NOTE, n.length * (1 + rnd() * h.len));
    return { ...n, start, vel, length };
  });
}

// ---------------------------------------------------------------- groove

/** Een groove: per rasterstap in een cyclus (een maat) hoe ver de aanslagen ernaast vallen, en hoe hard. */
export interface Groove {
  step: number;
  cycle: number;
  offs: (number | null)[];
  vels: (number | null)[];
}

/** Een groove uit aanslagen (tel van het stuk, aanslag 1 tot 127 als die er is), op een raster van `step`. */
export function grooveFrom(hits: { q: number; v?: number }[], step: number, cycle = 4): Groove | null {
  const slots = Math.max(1, Math.round(cycle / step));
  const sumO = new Array<number>(slots).fill(0);
  const cntO = new Array<number>(slots).fill(0);
  const sumV = new Array<number>(slots).fill(0);
  const cntV = new Array<number>(slots).fill(0);
  for (const h of hits) {
    const k = Math.round(h.q / step);
    const off = h.q - k * step;
    if (Math.abs(off) > step / 2 + 1e-12) continue;
    const i = mod(k, slots);
    sumO[i] += off;
    cntO[i]++;
    if (h.v !== undefined) {
      sumV[i] += h.v;
      cntV[i]++;
    }
  }
  if (!cntO.some((c) => c)) return null;
  return {
    step,
    cycle: slots * step,
    offs: sumO.map((s, i) => (cntO[i] ? s / cntO[i] : null)),
    vels: sumV.map((s, i) => (cntV[i] ? s / cntV[i] : null)),
  };
}

/**
 * De groove op noten leggen: elke noot gaat naar zijn rasterstap plus de afwijking van de groove daar (een stap
 * zonder aanslag in de groove: gewoon het raster). `strength` 0 tot 100; `vel` 0 tot 100 neemt ook de aanslag over.
 */
export function applyGroove(notes: Note[], g: Groove, base = 0, ids?: ReadonlySet<string>, strength = 100, vel = 0): Note[] {
  const slots = g.offs.length;
  return notes.map((n) => {
    if (ids && !ids.has(n.id)) return n;
    const k = Math.round((n.start + base) / g.step);
    const i = mod(k, slots);
    const target = k * g.step + (g.offs[i] ?? 0) - base;
    const start = Math.max(0, n.start + (target - n.start) * (strength / 100));
    const gv = g.vels[i];
    const v = gv !== null && vel > 0 ? Math.max(1, Math.min(127, Math.round(n.vel + (gv - n.vel) * (vel / 100)))) : n.vel;
    return { ...n, start, vel: v };
  });
}
