// Stemmingen voor het stemapparaat. Elke snaar staat hier als noot met octaaf
// (wetenschappelijke notatie: A4 is de A boven de middelste C, 440 Hz), van de
// laagste snaar naar de hoogste. De frequentie komt uit de toonhoogte, nooit
// uit een met de hand ingetypt getal.

import { parseNote } from "./theory";

export type Instrument = "guitar" | "bass" | "ukulele";

export interface Tuning {
  id: string;
  instrument: Instrument;
  name: { nl: string; en: string };
  /** Laag naar hoog, zoals "E2". */
  strings: string[];
}

export const TUNINGS: Tuning[] = [
  { id: "standard", instrument: "guitar", name: { nl: "Standaard", en: "Standard" }, strings: ["E2", "A2", "D3", "G3", "B3", "E4"] },
  { id: "dropD", instrument: "guitar", name: { nl: "Drop D", en: "Drop D" }, strings: ["D2", "A2", "D3", "G3", "B3", "E4"] },
  { id: "halfDown", instrument: "guitar", name: { nl: "Halve toon omlaag", en: "Half step down" }, strings: ["Eb2", "Ab2", "Db3", "Gb3", "Bb3", "Eb4"] },
  { id: "dStandard", instrument: "guitar", name: { nl: "Hele toon omlaag (D)", en: "Whole step down (D)" }, strings: ["D2", "G2", "C3", "F3", "A3", "D4"] },
  { id: "dropC", instrument: "guitar", name: { nl: "Drop C", en: "Drop C" }, strings: ["C2", "G2", "C3", "F3", "A3", "D4"] },
  { id: "dadgad", instrument: "guitar", name: { nl: "DADGAD", en: "DADGAD" }, strings: ["D2", "A2", "D3", "G3", "A3", "D4"] },
  { id: "openG", instrument: "guitar", name: { nl: "Open G", en: "Open G" }, strings: ["D2", "G2", "D3", "G3", "B3", "D4"] },
  { id: "openD", instrument: "guitar", name: { nl: "Open D", en: "Open D" }, strings: ["D2", "A2", "D3", "F#3", "A3", "D4"] },
  { id: "openE", instrument: "guitar", name: { nl: "Open E", en: "Open E" }, strings: ["E2", "B2", "E3", "G#3", "B3", "E4"] },
  { id: "openC", instrument: "guitar", name: { nl: "Open C", en: "Open C" }, strings: ["C2", "G2", "C3", "G3", "C4", "E4"] },
  { id: "bass4", instrument: "bass", name: { nl: "Bas, 4 snaren", en: "Bass, 4 strings" }, strings: ["E1", "A1", "D2", "G2"] },
  { id: "bass5", instrument: "bass", name: { nl: "Bas, 5 snaren", en: "Bass, 5 strings" }, strings: ["B0", "E1", "A1", "D2", "G2"] },
  { id: "bassDropD", instrument: "bass", name: { nl: "Bas, drop D", en: "Bass, drop D" }, strings: ["D1", "A1", "D2", "G2"] },
  // De ukelele is "re-entrant": de G-snaar staat hoger dan de C ernaast.
  { id: "ukulele", instrument: "ukulele", name: { nl: "Ukelele (GCEA)", en: "Ukulele (GCEA)" }, strings: ["G4", "C4", "E4", "A4"] },
  { id: "ukuleleLowG", instrument: "ukulele", name: { nl: "Ukelele, lage G", en: "Ukulele, low G" }, strings: ["G3", "C4", "E4", "A4"] },
];

export function tuningById(id: string): Tuning {
  return TUNINGS.find((t) => t.id === id) ?? TUNINGS[0];
}

/**
 * MIDI-nummer van een noot met octaaf. C4 = 60, A4 = 69. Het octaafnummer hoort
 * bij de letter, dus we rekenen vanaf de letter en tellen de voortekens erbij:
 * zo blijft Cb4 netjes 59 en B#3 netjes 60.
 */
export function noteToMidi(note: string): number | null {
  const m = /^([A-G])([#b]*)(-?\d)$/.exec(note.trim());
  if (!m) return null;
  const letter = parseNote(m[1])!;
  let acc = 0;
  for (const a of m[2]) acc += a === "#" ? 1 : -1;
  return 12 * (Number(m[3]) + 1) + letter + acc;
}

export function midiToFreq(midi: number, a4 = 440): number {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

/** Hoeveel cent f boven ref ligt. Honderd cent is een halve toon. */
export function centsBetween(f: number, ref: number): number {
  return 1200 * Math.log2(f / ref);
}

/** Dichtstbijzijnde MIDI-noot bij een frequentie, plus de afwijking in cent. */
export function nearestMidi(freq: number, a4 = 440): { midi: number; cents: number } {
  const exact = 69 + 12 * Math.log2(freq / a4);
  const midi = Math.round(exact);
  return { midi, cents: (exact - midi) * 100 };
}
