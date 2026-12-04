// Transponeren per stuk (stap 9 van docs/regions-ux.md). Een audio-region heeft zijn eigen `pitch` (halve tonen,
// regions.ts `setPitch`, de motor rekent het); een MIDI-blok heeft geen transpositie als instelling, dus daar
// schuiven de noten zelf (ook die van elke opgenomen ronde). Geen React: na te rekenen in scripts/verify-transpose.ts.

import type { MidiClip, Note } from "./midi";

/** Noten `st` halve tonen op of neer; wat buiten 0..127 zou vallen blijft op de rand. */
export function transposeNotes<N extends Pick<Note, "pitch">>(notes: N[], st: number): N[] {
  const k = Math.round(st);
  if (!k) return notes;
  return notes.map((n) => ({ ...n, pitch: Math.max(0, Math.min(127, n.pitch + k)) }));
}

/** Een MIDI-blok transponeren, ook de rondes van een lusopname. */
export function transposeClip(c: MidiClip, st: number): MidiClip {
  const out: MidiClip = { ...c, notes: transposeNotes(c.notes, st) };
  if (c.laps) out.laps = c.laps.map((l) => transposeNotes(l, st));
  return out;
}
