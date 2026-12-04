// Audio naar MIDI (stap 3 van docs/sampler.md), zoals Melody/Harmony/Drums to MIDI in Ableton: uit een opname noten
// maken. Melodie uit de toonhoogtemeting van Edit pitch, drums uit de aanslagen van de motor met een eenvoudige
// spectrumtoets (laag: kick, hoog: hi-hat, de rest: snare), akkoorden uit Detect chords. Geen React:
// scripts/verify-audiotomidi.ts.

import type { Note } from "./midi";
import { notesOf, type PitchTrack } from "./pitchEdit";
import { parseChord } from "./theory";

/** Een noot in tellen vanaf het begin van het nieuwe blok. */
export interface RawNote {
  pitch: number;
  start: number;
  length: number;
  vel: number;
}

export type DrumKind = "kick" | "snare" | "hat";
/** GM-noten van de kit (drums.ts GM_NOTE): kick 36, snare 38, gesloten hi-hat 42. */
export const GM_DRUM: Record<DrumKind, number> = { kick: 36, snare: 38, hat: 42 };
/** De samplerate waarop de drumtoets rekent (zoals Detect chords). */
export const CLASSIFY_SR = 22050;
/** Zo lang kijkt de spectrumtoets na een aanslag (seconden). */
export const HIT_WINDOW = 0.03;
/** Kortste noot (tellen). */
export const MIN_LEN = 1 / 16;

const clampPitch = (p: number) => Math.max(0, Math.min(127, Math.round(p)));

/** Melodie: de noten van een toonhoogtemeting die op `fromSec` (seconden in de take) begint; `toQ` zet seconden van de
 *  take om naar tellen in het nieuwe blok. */
export function melodyNotes(t: PitchTrack, fromSec: number, toQ: (sec: number) => number, vel = 96): RawNote[] {
  return notesOf(t).map((n) => {
    const a = toQ(fromSec + n.i0 * t.hop);
    const b = toQ(fromSec + n.i1 * t.hop);
    return { pitch: clampPitch(n.center), start: round(a), length: round(Math.max(MIN_LEN, b - a)), vel };
  });
}

/**
 * Energie onder 150 Hz (eenpolige laagdoorlaat), de totale energie, en de helderheid: de energie van het verschil tussen
 * opeenvolgende monsters gedeeld door de energie (ruis 2, hoger voor alleen hoog, bijna 0 voor alleen laag).
 */
export function bands(x: ArrayLike<number>, sr: number): { low: number; total: number; bright: number } {
  const al = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  let yl = 0, low = 0, total = 0, diff = 0, prev = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    yl += al * (v - yl);
    low += yl * yl;
    total += v * v;
    if (i > 0) diff += (v - prev) * (v - prev);
    prev = v;
  }
  return { low, total, bright: total > 0 ? diff / total : 0 };
}

/** Wat voor slag dit is, uit de eerste milliseconden na de aanslag: veel laag is een kick, heel helder een hi-hat. */
export function classifyHit(x: ArrayLike<number>, sr: number): DrumKind {
  const { low, total, bright } = bands(x, sr);
  if (total <= 0) return "snare";
  if (low / total > 0.45) return "kick";
  // De helderheid hangt af van de samplerate: geef geluid op CLASSIFY_SR (ruis is 2, een hi-hat ligt erboven).
  if (bright > 2.2) return "hat";
  return "snare";
}

/** Drums: per aanslag in `fromSec..toSec` (seconden in de take) een GM-noot van een zestiende, aanslag uit de sterkte. */
export function drumNotes(samples: Float32Array, sr: number, times: ArrayLike<number>, strengths: ArrayLike<number>, fromSec: number, toSec: number, toQ: (sec: number) => number): RawNote[] {
  let max = 0;
  for (let i = 0; i < times.length; i++) if (times[i] >= fromSec && times[i] < toSec) max = Math.max(max, strengths[i] ?? 0);
  const out: RawNote[] = [];
  const w = Math.round(HIT_WINDOW * sr);
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (t < fromSec || t >= toSec) continue;
    const a = Math.max(0, Math.round(t * sr));
    const kind = classifyHit(samples.subarray(a, Math.min(samples.length, a + w)), sr);
    const s = max > 0 ? (strengths[i] ?? 0) / max : 1;
    out.push({ pitch: GM_DRUM[kind], start: toQ(t), length: 0.25, vel: Math.max(1, Math.min(127, Math.round(40 + 87 * s))) });
  }
  return out;
}

/** Akkoorden: per stuk (in tellen) een akkoordnaam; gelijke na elkaar worden één. De grondtoon (of de slash-bas) in de bas
 *  (C2 tot B2), de akkoordtonen vanaf de grondtoon in C3 tot B3. Onherkenbare namen vallen weg. */
export function chordNotes(segs: { from: number; to: number; name: string }[], vel = 80): RawNote[] {
  const merged: { from: number; to: number; name: string }[] = [];
  for (const g of segs) {
    const last = merged.at(-1);
    if (last && last.name === g.name && Math.abs(last.to - g.from) < 1e-6) last.to = g.to;
    else merged.push({ ...g });
  }
  const out: RawNote[] = [];
  for (const g of merged) {
    const c = parseChord(g.name);
    if (!c || g.to <= g.from) continue;
    const len = g.to - g.from;
    out.push({ pitch: 36 + (c.bass ?? c.root), start: g.from, length: len, vel });
    const base = 48 + c.root;
    for (const i of c.intervals.slice(0, 4)) out.push({ pitch: base + i, start: g.from, length: len, vel });
  }
  return out;
}

/** Ruwe noten als noten van een blok (met id's), op volgorde, binnen `0..bars * 4` tellen (bij 4/4). */
export function toNotes(raw: RawNote[], quarters: number, newId: () => string): Note[] {
  return raw
    .filter((n) => n.start < quarters && n.start + n.length > 0)
    .map((n) => {
      const start = Math.max(0, n.start);
      return { id: newId(), pitch: clampPitch(n.pitch), start: round(start), length: round(Math.max(MIN_LEN, Math.min(n.length - (start - n.start), quarters - start))), vel: Math.round(n.vel) };
    })
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;
