// Noten die binnenkomen voor het scherm (stapinvoer in de piano roll): van een keyboard (via de MIDI-ronde in
// MidiControl.tsx) en van het computertoetsenbord (musical typing). Een klein doorgeefluik, geen React.

export interface NoteIn {
  pitch: number;
  vel: number;
  /** performance.now() bij binnenkomst. */
  at: number;
  source: "midi" | "keys";
}

const listeners = new Set<(n: NoteIn) => void>();

/** Luisteren naar aanslagen; geeft een functie die het luisteren stopt. */
export function onNoteIn(l: (n: NoteIn) => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function noteIn(pitch: number, vel: number, source: NoteIn["source"]) {
  const n = { pitch, vel, at: performance.now(), source };
  for (const l of listeners) l(n);
}

/** Of er iemand luistert (de MIDI-ronde hoeft anders niets te doen). */
export const hasNoteListeners = () => listeners.size > 0;
