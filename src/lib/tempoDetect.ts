// Tempo uit audio (docs/tempodetect.md, stap 3 van de lijst na docs/gaten.md): zoals Smart Tempo (Logic) en Beat
// Detective (Pro Tools). Uit de aanslagen van een region (transients.rs) het tempo, de tellen en de eerste maatstreep;
// daarna óf de tempokaart van het project zo zetten dat de maatstrepen op de opname vallen (`adaptTempos`), óf de region
// het tempo van het project laten volgen met een warp-marker op elke tel (`followMarkers`). Zonder React, zodat
// scripts/verify-tempodetect.ts het narekent.
//
// Hoe: de aanslagen worden een omhullende van 100 per seconde (sterkte, licht uitgesmeerd). Het tempo is de
// autocorrelatie daarvan tussen 60 en 200 tellen per minuut, met een voorkeur rond 120 (zoals Ellis 2007); de tellen
// zoekt dynamisch programmeren (een tel op een aanslag levert op, een afstand anders dan de periode kost). Elke tel
// gaat daarna naar de aanslag binnen een vijfde tel (precies), tellen zonder aanslag komen gelijk verdeeld ertussen. De eerste
// maatstreep is de fase (tel 1 van de maat) met de hardste aanslagen.

import type { MeterPoint, TempoPoint, TimeMap } from "./tempoMap";

export const FPS = 100;
export const MIN_TEMPO = 60;
export const MAX_TEMPO = 200;
/** Een tel mag hooguit zo ver van een aanslag liggen om erop te gaan, als deel van een tel (een achtste ligt op 0,5). */
export const SNAP_PART = 0.2;

export interface Onsets {
  /** Seconden in het bestand. */
  t: ArrayLike<number>;
  /** Sterkte 0 tot 1. */
  s: ArrayLike<number>;
}

export interface Beats {
  /** Tellen per minuut, gemiddeld over de hele region. */
  bpm: number;
  /** De tellen in seconden van het bestand, oplopend. */
  beats: number[];
  /** Index in `beats` van de eerste maatstreep (tel 1). */
  downbeat: number;
  /** Sterkte van de aanslag op elke tel (0 als er geen was), voor het raden van de maatsoort. */
  strength?: number[];
}

/** De omhullende: per frame (1/FPS s vanaf `from`) de sterkte van de aanslagen, uitgesmeerd over ±3 frames. */
export function envelope(on: Onsets, from: number, to: number): Float64Array {
  const n = Math.max(1, Math.ceil((to - from) * FPS) + 1);
  const env = new Float64Array(n);
  for (let i = 0; i < on.t.length; i++) {
    const t = on.t[i];
    if (t < from || t > to) continue;
    const c = (t - from) * FPS;
    for (let k = Math.floor(c) - 3; k <= Math.ceil(c) + 3; k++) {
      if (k < 0 || k >= n) continue;
      const d = k - c;
      env[k] += on.s[i] * Math.exp(-0.5 * (d / 1.5) ** 2);
    }
  }
  return env;
}

/** Het tempo (tellen per minuut) uit de omhullende: autocorrelatie met een voorkeur rond 120. */
export function estimateTempo(env: Float64Array): number | null {
  let best = -1;
  let bestLag = 0;
  const score = (lag: number) => {
    let r = 0;
    for (let i = lag; i < env.length; i++) r += env[i] * env[i - lag];
    // Voorkeur: log-normaal rond 0,5 s (120), een octaaf breed.
    const w = Math.exp(-0.5 * (Math.log2(lag / FPS / 0.5) / 1) ** 2);
    return r * w;
  };
  const lo = Math.floor((60 * FPS) / MAX_TEMPO);
  const hi = Math.ceil((60 * FPS) / MIN_TEMPO);
  const scores: number[] = [];
  for (let lag = lo; lag <= hi; lag++) {
    const s = score(lag);
    scores[lag] = s;
    if (s > best) [best, bestLag] = [s, lag];
  }
  if (!(best > 0)) return null;
  // Tussen de frames: een parabool door de buren.
  const a = scores[bestLag - 1] ?? best;
  const c = scores[bestLag + 1] ?? best;
  const den = a - 2 * best + c;
  const lag = den < 0 ? bestLag + (0.5 * (a - c)) / den : bestLag;
  return (60 * FPS) / lag;
}

/** De tellen (frames) met dynamisch programmeren: periode `period` frames, `tight` hoe streng de afstand telt. */
export function trackBeats(env: Float64Array, period: number, tight = 100): number[] {
  const n = env.length;
  const score = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    let bestPrev = -1;
    let bestVal = 0;
    const lo = Math.max(0, Math.round(t - 2 * period));
    const hi = Math.round(t - period / 2);
    for (let p = lo; p <= hi; p++) {
      const v = score[p] - tight * Math.log((t - p) / period) ** 2;
      if (bestPrev < 0 || v > bestVal) [bestPrev, bestVal] = [p, v];
    }
    score[t] = env[t] + (bestPrev >= 0 ? Math.max(0, bestVal) : 0);
    back[t] = bestPrev >= 0 && bestVal > 0 ? bestPrev : -1;
  }
  // Het eind: de beste in de laatste periode.
  let t = n - 1;
  for (let k = Math.max(0, Math.round(n - period)); k < n; k++) if (score[k] > score[t]) t = k;
  const out: number[] = [];
  while (t >= 0) {
    out.push(t);
    t = back[t];
  }
  return out.reverse();
}

/**
 * Tempo, tellen en eerste maatstreep van de aanslagen tussen `from` en `to` (seconden in het bestand). `perBar`: tellen
 * per maat (4 in 4/4). Null als er te weinig is (minder dan acht aanslagen).
 */
export function detectBeats(on: Onsets, from: number, to: number, perBar = 4): Beats | null {
  const list: { t: number; s: number }[] = [];
  for (let i = 0; i < on.t.length; i++) if (on.t[i] >= from && on.t[i] <= to) list.push({ t: on.t[i], s: on.s[i] });
  if (list.length < 8) return null;
  const env = envelope(on, from, to);
  const bpm0 = estimateTempo(env);
  if (!bpm0) return null;
  const frames = trackBeats(env, (60 * FPS) / bpm0);
  if (frames.length < 4) return null;
  // Precies: naar de dichtstbijzijnde aanslag binnen SNAP_PART van een tel, anders later gelijk verdeeld tussen de buren
  // die er een hebben. Twee tellen nooit op dezelfde aanslag.
  const win = (SNAP_PART * 60) / bpm0;
  const used = new Set<number>();
  const snapped = frames.map((f) => {
    const t = from + f / FPS;
    let hit = -1;
    for (let k = 0; k < list.length; k++) if (!used.has(k) && Math.abs(list[k].t - t) <= win && (hit < 0 || Math.abs(list[k].t - t) < Math.abs(list[hit].t - t))) hit = k;
    if (hit < 0) return null;
    used.add(hit);
    return list[hit];
  });
  const known = snapped.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  if (known.length < 4) return null;
  // Tellen in de stilte voor de eerste en na de laatste aanslag tellen niet.
  const lo = known[0];
  const keep = (a: unknown[]) => a.slice(lo, known[known.length - 1] + 1);
  frames.splice(0, frames.length, ...(keep(frames) as number[]));
  snapped.splice(0, snapped.length, ...(keep(snapped) as typeof snapped));
  for (let k = 0; k < known.length; k++) known[k] -= lo;
  const beats = frames.map((f, i) => snapped[i]?.t ?? from + f / FPS);
  for (let k = 0; k + 1 < known.length; k++) {
    const [a, b] = [known[k], known[k + 1]];
    for (let i = a + 1; i < b; i++) beats[i] = beats[a] + ((beats[b] - beats[a]) * (i - a)) / (b - a);
  }
  // Tel 1: de fase met de hardste aanslagen (gemiddeld, zodat een fase met meer tellen niet vanzelf wint).
  let downbeat = 0;
  let loud = -1;
  for (let k = 0; k < Math.min(perBar, beats.length); k++) {
    let sum = 0;
    let count = 0;
    for (let i = k; i < beats.length; i += perBar) {
      sum += snapped[i]?.s ?? 0;
      count++;
    }
    if (sum / count > loud + 1e-12) [loud, downbeat] = [sum / count, k];
  }
  const span = beats[beats.length - 1] - beats[0];
  const bpm = span > 0 ? (60 * (beats.length - 1)) / span : bpm0;
  return { bpm, beats, downbeat, strength: snapped.map((x) => x?.s ?? 0) };
}

/** De fase met de hardste aanslagen bij `perBar` tellen per maat, en hoeveel harder die is dan de rest gemiddeld. */
export function meterContrast(strength: readonly number[], perBar: number): { phase: number; contrast: number } {
  const total = strength.reduce((a, b) => a + b, 0);
  let phase = 0;
  let best = -1;
  let bestSum = 0;
  let bestCount = 0;
  for (let k = 0; k < Math.min(perBar, strength.length); k++) {
    let sum = 0;
    let count = 0;
    for (let i = k; i < strength.length; i += perBar) {
      sum += strength[i];
      count++;
    }
    if (sum / count > best + 1e-12) [best, phase, bestSum, bestCount] = [sum / count, k, sum, count];
  }
  const rest = strength.length - bestCount;
  return { phase, contrast: rest > 0 && best >= 0 ? best - (total - bestSum) / rest : 0 };
}

/** Maatsoorten die het raden probeert (tellen per maat). */
export const METER_GUESSES = [2, 3, 4, 5, 6, 7];
/** Een andere maatsoort dan die van het project moet zoveel duidelijker zijn. */
export const GUESS_MARGIN = 1.15;
/** En het accent minstens zoveel van de gemiddelde sterkte. */
export const GUESS_FLOOR = 0.05;

/**
 * De maatsoort uit de accenten (tellen per maat, en de fase van tel 1). Elke kandidaat heeft minstens twee hele maten
 * nodig; een andere dan `fallback` (die van het project) wint alleen als zijn accent GUESS_MARGIN keer duidelijker is en
 * boven GUESS_FLOOR van de gemiddelde sterkte ligt.
 */
export function guessMeter(strength: readonly number[], fallback: number): { perBar: number; phase: number } {
  const own = meterContrast(strength, fallback);
  const mean = strength.length ? strength.reduce((a, b) => a + b, 0) / strength.length : 0;
  let pick = { perBar: fallback, phase: own.phase };
  let best = own.contrast * GUESS_MARGIN;
  for (const p of METER_GUESSES) {
    if (p === fallback || strength.length < 2 * p) continue;
    const c = meterContrast(strength, p);
    if (c.contrast > best + 1e-12 && c.contrast >= GUESS_FLOOR * mean) [best, pick] = [c.contrast, { perBar: p, phase: c.phase }];
  }
  return pick;
}

/** De maatstrepen: vanaf tel `phase`, elke maat `perBarAt(k)` tellen verder (k is de maat vanaf de eerste). */
export function downbeatsFor<T>(beats: readonly T[], phase: number, perBarAt: (k: number) => number): T[] {
  const out: T[] = [];
  for (let i = phase, k = 0; i < beats.length; i += Math.max(1, perBarAt(k)), k++) out.push(beats[i]);
  return out;
}

/**
 * Maatsoorten met `num/den` van maat `from` tot `to` (niet meer): punten daartussen gaan weg, op `to` geldt weer wat er
 * stond (een punt daar blijft). Een punt dat niets verandert komt er niet bij.
 */
export function meterSpan(map: TimeMap, from: number, to: number, num: number, den: number): MeterPoint[] {
  const before = from > 0 ? map.meterAt(from - 1) : { num: 4, den: 4 };
  const after = map.meterAt(to);
  const out: MeterPoint[] = map.meters.filter((m) => m.bar < from || m.bar >= to).map((m) => ({ ...m }));
  if (before.num !== num || before.den !== den) out.push({ bar: from, num, den });
  if (!map.meters.some((m) => m.bar === to) && (after.num !== num || after.den !== den)) out.push({ bar: to, num: after.num, den: after.den });
  return out.sort((a, b) => a.bar - b.bar);
}

/**
 * De tempokaart die de maatstrepen op de opname legt (Smart Tempo "Adapt"). `downbeats`: de maatstrepen in seconden van
 * de tijdlijn (oplopend, minstens twee). De eerste komt op de dichtstbijzijnde maatstreep `first`; de maat ervoor wordt
 * zo lang dat hij daar precies eindigt (hooguit anderhalf keer langer of korter). Elke volgende maat krijgt het tempo tot
 * de volgende maatstreep; na de laatste geldt weer het oude tempo. Op maat 0 kan de maat ervoor niet: leg de eerste
 * maatstreep dan zelf op 0 (de studio schuift de region zo dat hij op een hele maat valt). Geeft het tempo op maat 0 (`bpm`), de wisselingen en
 * de maat van de eerste maatstreep.
 */
export function adaptTempos(map: TimeMap, downbeats: number[]): { bpm: number; tempos: TempoPoint[]; first: number } | null {
  if (downbeats.length < 2) return null;
  const first = Math.max(0, Math.round(map.bar(downbeats[0])));
  const set: TempoPoint[] = [];
  const prev = first - 1;
  if (prev >= 0 && Math.abs(map.sec(first) - downbeats[0]) > 1e-4) set.push({ bar: prev, bpm: (60 * map.quartersIn(prev)) / (downbeats[0] - map.sec(prev)) });
  for (let k = 0; k + 1 < downbeats.length; k++) {
    const bar = first + k;
    set.push({ bar, bpm: (60 * map.quartersIn(bar)) / (downbeats[k + 1] - downbeats[k]) });
  }
  const end = first + downbeats.length - 1;
  const from = set[0].bar;
  const old = map.tempos.filter((p) => p.bar < from - 1e-9 || p.bar > end + 1e-9);
  // Na de laatste maatstreep weer het oude tempo (als daar geen eigen punt staat).
  const after = map.tempos.some((p) => Math.abs(p.bar - end) < 1e-9) ? map.tempos.filter((p) => Math.abs(p.bar - end) < 1e-9) : [{ bar: end, bpm: map.bpmAt(end) }];
  const all = [...old, ...set, ...after].sort((a, b) => a.bar - b.bar);
  // Een punt op maat 0 is het tempo van het project.
  const zero = all.find((p) => p.bar <= 1e-9);
  return { bpm: zero ? zero.bpm : map.bpm, tempos: all.filter((p) => p.bar > 1e-9), first };
}

/**
 * Warp-markers waarmee een region het tempo van het project volgt (Smart Tempo "Keep", Flex): elke tel klinkt op een
 * gelijke afstand van 60/bpm seconden vanaf de eerste ("zoals het klinkt", zie docs/quantize.md). De region wordt
 * elastisch met `bpm`.
 */
export function followMarkers(b: Beats): [number, number][] {
  const step = 60 / b.bpm;
  return b.beats.map((t, i) => [t, b.beats[0] + i * step]);
}
