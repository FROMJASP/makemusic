// MIDI opnemen en invoeren (stap 5 van docs/pianoroll.md, deel a): het toetsenbord van de computer als keyboard
// (musical typing), stapinvoer in de piano roll en samenvoegen van een opname met het blok dat er al lag. Geen React;
// het rekenwerk staat in scripts/verify-midirecord.ts.

import { noteId, recordedClip, type MidiClip, type Note, type RecordedNote } from "./midi";
import type { TimeMap } from "./tempoMap";

// ---------------------------------------------------------------- musical typing

/**
 * De toetsen van het computertoetsenbord als pianotoetsen, zoals Logic en Ableton: de middelste letterrij is wit
 * (A is de C), de rij erboven zwart. Op `KeyboardEvent.code`, dus gelijk op QWERTY, AZERTY en Dvorak.
 */
export const TYPING_KEYS: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
  KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
};
/** Octaaf omlaag en omhoog, aanslag zachter en harder (zoals Ableton en Logic). */
export const TYPING_CONTROL = { KeyZ: "octDown", KeyX: "octUp", KeyC: "velDown", KeyV: "velUp" } as const;
export const TYPING_LETTER: Record<string, string> = Object.fromEntries(Object.keys(TYPING_KEYS).map((c) => [c, c === "Semicolon" ? ";" : c === "Quote" ? "'" : c.slice(3)]));

export interface TypingState {
  /** De toonhoogte van de A-toets (een C). */
  base: number;
  vel: number;
}
export const TYPING_DEFAULT: TypingState = { base: 60, vel: 100 };

/** De noot van een toets, of null; nooit buiten 0 tot 127. */
export function typingPitch(code: string, st: TypingState): number | null {
  const k = TYPING_KEYS[code];
  if (k === undefined) return null;
  const p = st.base + k;
  return p >= 0 && p <= 127 ? p : null;
}

/** Een bedieningstoets (Z, X, C, V) toepassen. Octaaf van C-1 tot C8, aanslag in stappen van 20 tussen 1 en 127. */
export function typingControl(code: string, st: TypingState): TypingState | null {
  const c = TYPING_CONTROL[code as keyof typeof TYPING_CONTROL];
  if (!c) return null;
  if (c === "octDown") return { ...st, base: Math.max(0, st.base - 12) };
  if (c === "octUp") return { ...st, base: Math.min(108, st.base + 12) };
  if (c === "velDown") return { ...st, vel: Math.max(1, st.vel - 20) };
  return { ...st, vel: Math.min(127, st.vel === 1 ? 20 : st.vel + 20) };
}

export function cleanTyping(x: unknown): TypingState {
  const o = (x ?? {}) as Partial<TypingState>;
  const base = typeof o.base === "number" && Number.isFinite(o.base) ? Math.max(0, Math.min(108, Math.round(o.base / 12) * 12)) : TYPING_DEFAULT.base;
  const vel = typeof o.vel === "number" && Number.isFinite(o.vel) ? Math.max(1, Math.min(127, Math.round(o.vel))) : TYPING_DEFAULT.vel;
  return { base, vel };
}

// ---------------------------------------------------------------- stapinvoer

/** Noten die zo kort na elkaar komen (ms) vallen op dezelfde stap: een akkoord. */
export const CHORD_MS = 60;

/**
 * Stapinvoer: een noot op `at` (tellen in het blok) met de lengte van een stap. `chord` zegt of hij bij de vorige
 * aanslag hoort (dan blijft de stap staan). Geeft de noten en de plek voor de volgende aanslag.
 */
export function stepInsert(notes: Note[], at: number, step: number, pitch: number, vel: number, chord: boolean): { notes: Note[]; at: number; id: string } {
  const pos = chord ? at - step : at;
  const id = noteId();
  // Dezelfde toon op dezelfde plek: niet dubbel.
  const rest = notes.filter((n) => !(n.pitch === pitch && Math.abs(n.start - pos) < 1e-9));
  return { notes: [...rest, { id, pitch, start: pos, length: step, vel }].sort((a, b) => a.start - b.start || a.pitch - b.pitch), at: pos + step, id };
}

/** Een rust: de plek schuift een stap op. Terug: de noten van de laatste stap weg en de plek een stap terug. */
export function stepBack(notes: Note[], at: number, step: number): { notes: Note[]; at: number } {
  const pos = Math.max(0, at - step);
  return { notes: notes.filter((n) => !(n.start >= pos - 1e-9 && n.start < at - 1e-9)), at: pos };
}

// ---------------------------------------------------------------- samenvoegen

/** Tellen tussen twee plekken in maten (de maatsoort telt mee). */
const quarters = (map: TimeMap, a: number, b: number) => (map.changes ? map.quartersBetween(a, b) : (b - a) * 4);

/**
 * Een opname samenvoegen met een blok dat er al lag (Merge in Logic en Cubase): de noten erbij op hun plek, het blok
 * groeit naar voren of naar achteren tot de opname erin past. Het blok houdt zijn id, kleur en controllers.
 */
export function mergeRecorded(target: MidiClip, rec: MidiClip, map: TimeMap): MidiClip {
  let t: MidiClip = { ...target, notes: target.notes.map((n) => ({ ...n })) };
  // Naar voren groeien: eerst de offset opmaken (de inhoud die er al voor lag), dan de noten opschuiven.
  if (rec.start < t.start - 1e-9) {
    const d = t.start - rec.start;
    const off = t.offset ?? 0;
    const used = Math.min(off, d);
    const shift = quarters(map, rec.start, t.start) - used * 4;
    t = {
      ...t,
      start: rec.start,
      bars: t.bars + d,
      offset: off - used || undefined,
      notes: shift > 1e-9 ? t.notes.map((n) => ({ ...n, start: n.start + shift })) : t.notes,
      ...(t.cc && shift > 1e-9 ? { cc: Object.fromEntries(Object.entries(t.cc).map(([k, pts]) => [k, pts!.map((p) => ({ ...p, at: p.at + shift }))])) } : {}),
    };
    if (t.offset === undefined) delete t.offset;
  }
  const recEnd = rec.start + rec.bars;
  if (recEnd > t.start + t.bars + 1e-9) t = { ...t, bars: recEnd - t.start };
  // Waar tel nul van de opname in de inhoud van het blok ligt.
  const base = quarters(map, t.start, rec.start) + (t.offset ?? 0) * 4;
  const added = rec.notes.map((n) => ({ ...n, id: noteId(), start: n.start + base }));
  return { ...t, notes: [...t.notes, ...added].sort((a, b) => a.start - b.start || a.pitch - b.pitch) };
}

/** Het MIDI-blok waarmee een opname samengaat: het eerste dat de opname raakt (patroonblokken niet). */
export function mergeTarget<C extends { id: string; start: number; bars: number }>(list: C[], rec: MidiClip, isMidi: (c: C) => boolean): C | undefined {
  return list.find((c) => isMidi(c) && c.start < rec.start + rec.bars - 1e-9 && c.start + c.bars > rec.start + 1e-9);
}

// ---------------------------------------------------------------- takes per lusronde (stap 5b)

/**
 * Opnemen in een lus met de stand Takes: elke ronde blijft bewaard in het blok (`laps`), de laatste ronde met noten
 * klinkt. Noten in maten op de tijdbalk met hun ronde (de motor legt ze al binnen de lus). Null zonder noten.
 */
export function lapClip(notes: (RecordedNote & { lap: number })[], from: number, to: number): MidiClip | null {
  const rounds = [...new Set(notes.map((n) => n.lap))].sort((a, b) => a - b);
  const laps: Note[][] = [];
  for (const r of rounds) {
    const c = recordedClip(notes.filter((n) => n.lap === r), from, to);
    if (c?.notes.length) laps.push(c.notes);
  }
  if (!laps.length) return null;
  const clip = recordedClip(notes, from, to)!;
  const last = laps.length - 1;
  return { ...clip, notes: laps[last].map((n) => ({ ...n })), ...(laps.length > 1 ? { laps, lap: last } : {}) };
}

/** Alle rondes samen (nieuwe id's). */
function allLaps(laps: Note[][]): Note[] {
  return laps.flat().map((n) => ({ ...n, id: noteId() })).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/**
 * Een andere ronde laten klinken (`i`, of -1 voor alle samen). Wat je aan de klinkende ronde veranderde gaat eerst
 * terug in zijn ronde; bij "alle samen" niet (dat is afgeleid).
 */
export function pickLap(c: MidiClip, i: number): MidiClip {
  const laps = c.laps;
  if (!laps || laps.length < 2 || i === (c.lap ?? laps.length - 1) || i < -1 || i >= laps.length) return c;
  const cur = c.lap ?? laps.length - 1;
  const kept = cur >= 0 ? laps.map((l, k) => (k === cur ? c.notes.map((n) => ({ ...n })) : l)) : laps;
  return { ...c, laps: kept, lap: i, notes: i < 0 ? allLaps(kept) : kept[i].map((n) => ({ ...n, id: noteId() })) };
}

/**
 * Waar een Capture MIDI-blok komt: in een lus de lus, anders van de maat van de eerste noot tot na de laatste.
 * Null zonder noten.
 */
export function captureRange(notes: RecordedNote[], loop: { from: number; to: number } | null): { from: number; to: number | null } | null {
  if (!notes.length) return null;
  if (loop && loop.to > loop.from) return { from: loop.from, to: loop.to };
  return { from: Math.max(0, Math.floor(Math.min(...notes.map((n) => n.start)) + 1e-9)), to: null };
}
