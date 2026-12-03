// Noten op de toonsoort (zoals in Bitwig): welke toonsoort er op een plek geldt (de toonsoort van
// het deel, de Key-liniaal), of een noot erin valt, en een noot naar de toonsoort trekken.
// Zonder React; nagerekend in scripts/verify-keysnap.ts.

import type { Key } from "./theory";
import { scalePitchClasses } from "./theory";
import { BEATS_PER_BAR, type MidiClip, type Note } from "./midi";
import type { TimeMap } from "./tempoMap";

type Song = { key: Key; sections: { key?: Key | null; bars: unknown[] }[] };

/** De toonsoort op maat `bar` (over alle delen heen). Voor het begin het eerste deel, na het eind het laatste. */
export function keyAtBar(song: Song, bar: number): Key {
  let at = 0;
  let last: Key = song.key;
  for (const s of song.sections) {
    last = s.key ?? song.key;
    if (bar < at + s.bars.length - 1e-9) return last;
    at += s.bars.length;
  }
  return last;
}

/** Of een toonhoogte in de toonsoort valt. */
export function inKey(pitch: number, key: Key): boolean {
  return scalePitchClasses(key).includes(((pitch % 12) + 12) % 12);
}

/**
 * De dichtstbijzijnde toonhoogte in de toonsoort. Een noot buiten een majeur- of mineurladder ligt
 * altijd precies tussen twee laddertonen (midden in een hele toon); `dir` kiest dan: 1 omhoog,
 * -1 (of niets) omlaag. Binnen de toonsoort blijft hij staan.
 */
export function snapPitch(pitch: number, key: Key, dir: 1 | -1 = -1): number {
  if (inKey(pitch, key)) return pitch;
  for (let d = 1; d <= 6; d++) {
    const first = pitch + d * dir;
    if (inKey(first, key)) return clampPitch(first);
    const other = pitch - d * dir;
    if (inKey(other, key)) return clampPitch(other);
  }
  return pitch;
}

/** `steps` laddertonen op of neer vanaf `pitch` (eerst naar de toonsoort, dan tellen). */
export function stepInKey(pitch: number, steps: number, key: Key): number {
  let p = snapPitch(pitch, key, steps > 0 ? 1 : -1);
  if (p !== pitch && steps !== 0) steps -= Math.sign(steps);
  const dir = Math.sign(steps);
  for (let n = Math.abs(steps); n > 0; n--) {
    do p += dir;
    while (!inKey(p, key) && p > 0 && p < 127);
  }
  return clampPitch(p);
}

/** Hoeveel laddertonen `to` boven `from` ligt (negatief eronder); beide eerst naar de toonsoort (omlaag). */
export function scaleSteps(from: number, to: number, key: Key): number {
  const a = snapPitch(from, key);
  const b = snapPitch(to, key);
  let n = 0;
  for (let p = Math.min(a, b) + 1; p <= Math.max(a, b); p++) if (inKey(p, key)) n++;
  return b >= a ? n : -n;
}

const clampPitch =(p: number) => Math.max(0, Math.min(127, p));

/** De plek van een tel uit de inhoud van een blok op de tijdlijn, in maten. */
export function noteBar(clip: Pick<MidiClip, "start" | "offset">, beat: number, map: TimeMap): number {
  return map.barOfQ(map.qAt(clip.start) - (clip.offset ?? 0) * BEATS_PER_BAR + beat);
}

/** Stukken van de inhoud van een blok (in tellen, vanaf 0) met elk hun toonsoort. Het laatste loopt door. */
export function keySegments(song: Song, clip: Pick<MidiClip, "start" | "offset">, map: TimeMap): { from: number; to: number; key: Key }[] {
  const base = map.qAt(clip.start) - (clip.offset ?? 0) * BEATS_PER_BAR;
  const out: { from: number; to: number; key: Key }[] = [];
  let at = 0;
  for (const s of song.sections) {
    const key = s.key ?? song.key;
    const from = Math.max(0, map.qAt(at) - base);
    at += s.bars.length;
    const to = map.qAt(at) - base;
    if (to <= from + 1e-9) continue;
    const prev = out.at(-1);
    if (prev && prev.key.tonic === key.tonic && prev.key.mode === key.mode) prev.to = to;
    else out.push({ from, to, key });
  }
  if (!out.length) out.push({ from: 0, to: Infinity, key: song.key });
  out[0].from = 0;
  out[out.length - 1].to = Infinity;
  return out;
}

/** De toonsoort bij een tel uit de inhoud van een blok. */
export function keyAtBeat(segs: { from: number; to: number; key: Key }[], beat: number): Key {
  return (segs.find((s) => beat >= s.from - 1e-9 && beat < s.to - 1e-9) ?? segs[segs.length - 1]).key;
}

/** Noten (of alleen `ids`) naar de toonsoort op hun begin trekken; gelijk tussen twee: omlaag. */
export function fitToKey(notes: Note[], segs: { from: number; to: number; key: Key }[], ids?: ReadonlySet<string>): Note[] {
  return notes.map((n) => (ids && !ids.has(n.id) ? n : { ...n, pitch: snapPitch(n.pitch, keyAtBeat(segs, n.start)) }));
}
