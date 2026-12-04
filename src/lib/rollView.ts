// Zien in de piano roll (stap 2 van docs/pianoroll.md): rijen (vouwen), raster met triolen en
// gepunteerd, kleuren, spookblokken, drumnamen en de akkoordnaam van de selectie. Zuivere functies,
// in verify:theory (scripts/verify-rollview.ts). Geen React, geen CSS.

import { BEATS_PER_BAR, type MidiClip, type Note } from "./midi";
import { chordTones, noteName, parseChord, scalePitchClasses, type Key } from "./theory";
import { padNote, type Pad } from "./drums";

/** Wat de piano roll laat zien; per project bewaard (`StudioState.rollView`). */
export interface RollView {
  /** Pixels per tel en per rij. */
  ppb?: number;
  row?: number;
  /** Raster in tellen (1 is een kwartnoot) en of het triolen of gepunteerd is. */
  grid?: number;
  tuplet?: "t" | "d";
  color?: "track" | "vel" | "pitch";
  /** Alleen rijen met noten, of alleen de toonladder. */
  fold?: "notes" | "scale";
  /** Andere blokken op de achtergrond: van dit spoor of van alle sporen. */
  ghosts?: "track" | "all";
  /** De baan onderin: aanslag (zonder), release velocity ("rel") of een controller ("cc1", "bend", ...). */
  lane?: string;
  /** Kwantiseren: sterkte, swing, begin of ook eind, drempel, tijdens opnemen (stap 4, midiTiming.ts). */
  q?: import("./midiTiming").QuantizeSet;
  /** Notatie in plaats van de piano roll (ScoreEditor.tsx). */
  mode?: "score";
  /** Pixels per kwartnoot in de notatie. */
  sppq?: number;
}

export const ROW_MIN = 6;
export const ROW_MAX = 30;
export const PPB_MIN = 8;
export const PPB_MAX = 480;
export const ROW_DEFAULT = 12;
export const PPB_DEFAULT = 40;

/** De rasterstap in tellen: 1/4 is 1, triolen twee derde, gepunteerd anderhalf. */
export function gridStep(base: number, tuplet?: "t" | "d"): number {
  return tuplet === "t" ? (base * 2) / 3 : tuplet === "d" ? base * 1.5 : base;
}

/**
 * De rijen van boven naar beneden (toonhoogtes). Zonder vouwen alle 128. "notes": alleen toonhoogtes
 * met een noot (en de pitches in `keep`, zoals wat je net sleept). "scale": alleen de toonladder.
 * Nooit leeg: zonder noten de middelste C.
 */
export function rowsFor(fold: RollView["fold"], notes: Note[], key: Key, keep: number[] = []): number[] {
  if (!fold) return Array.from({ length: 128 }, (_, i) => 127 - i);
  if (fold === "scale") {
    const pcs = new Set(scalePitchClasses(key));
    return Array.from({ length: 128 }, (_, i) => 127 - i).filter((p) => pcs.has(p % 12));
  }
  const set = new Set([...notes.map((n) => n.pitch), ...keep]);
  if (!set.size) set.add(60);
  return [...set].sort((a, b) => b - a);
}

/** Kleur van een noot. Per aanslag: van blauw (zacht) via groen naar rood (hard). Per toonhoogte: een kleur per pitch class. */
export function noteColor(mode: RollView["color"], n: Note, track: string): string {
  if (mode === "vel") {
    const t = Math.max(0, Math.min(1, (n.vel - 1) / 126));
    return `hsl(${Math.round(220 - t * 220)} 70% 55%)`;
  }
  if (mode === "pitch") return `hsl(${Math.round(((n.pitch % 12) * 7 % 12) * 30)} 62% 56%)`;
  return track;
}

/**
 * De noten van andere blokken, op de tellen van dit blok (de inhoud: tel 0 is het begin van het
 * patroon, dus met `offset`). Alleen wat in het venster van dat blok klinkt.
 */
export function ghostNotes(clip: MidiClip, others: { clip: MidiClip; color: string }[]): { pitch: number; start: number; length: number; color: string }[] {
  const out: { pitch: number; start: number; length: number; color: string }[] = [];
  const here = (clip.offset ?? 0) * BEATS_PER_BAR;
  for (const o of others) {
    if (o.clip.id === clip.id) continue;
    const off = (o.clip.offset ?? 0) * BEATS_PER_BAR;
    const end = off + o.clip.bars * BEATS_PER_BAR;
    // Tel `b` van het andere blok ligt op maat o.start + (b - off) / 4, en die maat is hier tel (maat - clip.start) * 4 + here.
    const shift = (o.clip.start - clip.start) * BEATS_PER_BAR + here - off;
    for (const n of o.clip.notes) {
      if (n.mute || n.start >= end || n.start + n.length <= off) continue;
      const a = Math.max(n.start, off);
      const b = Math.min(n.start + n.length, end);
      out.push({ pitch: n.pitch, start: a + shift, length: b - a, color: o.color });
    }
  }
  return out;
}

/** Namen per toonhoogte voor een drumkit: de pads van de kit (eigen noot of GM). */
export function drumRowNames(pads: Pad[], names: Record<string, string>): Map<number, string> {
  const m = new Map<number, string>();
  for (const p of pads) {
    const n = padNote(p);
    if (!m.has(n)) m.set(n, names[p.sound] ?? p.sound);
  }
  return m;
}

/** Akkoorden die we herkennen, in volgorde van voorkeur als twee hetzelfde klinken (C6 en Am7). */
const SUFFIXES = ["", "m", "7", "maj7", "m7", "dim", "aug", "sus4", "sus2", "5", "6", "m6", "dim7", "m7b5", "mmaj7", "7sus4", "add9", "madd9", "9", "maj9", "m9", "69"];

/**
 * De akkoordnaam van een stel toonhoogtes (minstens twee pitch classes), gespeld in de toonsoort.
 * De laagste noot als grondtoon gaat voor; ligt een andere grondtoon onderin, dan met schuine streep
 * ("C/E"). Onbekend: null.
 */
export function chordOfPitches(pitches: number[], key?: Key): string | null {
  if (!pitches.length) return null;
  const pcs = [...new Set(pitches.map((p) => ((p % 12) + 12) % 12))].sort((a, b) => a - b);
  if (pcs.length < 2) return null;
  const bass = ((Math.min(...pitches) % 12) + 12) % 12;
  const want = pcs.join(",");
  let best: { root: number; suf: string } | null = null;
  for (const suf of SUFFIXES) {
    for (let root = 0; root < 12; root++) {
      const c = parseChord(`${noteName(root)}${suf}`);
      if (!c) continue;
      const got = [...new Set(chordTones(c).map((x) => ((x % 12) + 12) % 12))].sort((a, b) => a - b).join(",");
      if (got !== want) continue;
      if (root === bass) return `${noteName(root, key)}${suf}`;
      if (!best) best = { root, suf };
    }
  }
  if (!best) return null;
  return `${noteName(best.root, key)}${best.suf}/${noteName(bass, key)}`;
}

/** Zoom zodat `beats` tellen en `rows` rijen in een vak van `w` bij `h` pixels passen (met wat lucht). */
export function fitZoom(beats: number, rows: number, w: number, h: number): { ppb: number; row: number } {
  const ppb = Math.max(PPB_MIN, Math.min(PPB_MAX, (w * 0.9) / Math.max(0.25, beats)));
  const row = Math.max(ROW_MIN, Math.min(ROW_MAX, Math.floor((h * 0.85) / Math.max(1, rows))));
  return { ppb, row };
}
