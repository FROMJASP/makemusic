// Plek op de notenbalk (stap 2 van docs/notatie.md): sleutels, hoogte van een noot op de balk, voortekening,
// stokrichting en de maten van een MIDI-blok uit de tempokaart. Geen React; controles in scripts/verify-notation.ts.
//
// Een plek op de balk is een `step`: 0 is de onderste lijn, 8 de bovenste, elke stap een lijn of tussenruimte.

import type { Key } from "../theory";
import { BEATS_PER_BAR, type MidiClip } from "../midi";
import type { TimeMap } from "../tempoMap";
import { signatureAlters, type Spelled } from "./spell";
import type { ScoreBar } from "./rhythm";

/**
 * Sleutels: G, F, en voor gitaar en basgitaar dezelfde met een 8 eronder (klinkt een octaaf lager dan genoteerd).
 * `perc` is de percussiesleutel: plekken zoals op de G-sleutel, maar elke plek is een klank (drums.ts), geen toon.
 */
export type Clef = "treble" | "bass" | "treble8vb" | "bass8vb" | "perc";

/** Wat een spoor laat zien: één balk (automatisch of vast), twee voor piano, of gitaar en basgitaar. */
export type StaffKind = "auto" | "treble" | "bass" | "grand" | "guitar" | "bassGuitar" | "drums";

/** Diatonisch nummer (octaaf * 7 + letter) van de onderste lijn, zoals genoteerd. */
const BOTTOM: Record<Clef, number> = { treble: 4 * 7 + 2, bass: 2 * 7 + 4, treble8vb: 4 * 7 + 2, bass8vb: 2 * 7 + 4, perc: 4 * 7 + 2 };
/** Hoeveel octaven hoger genoteerd dan het klinkt. */
export const CLEF_SHIFT: Record<Clef, number> = { treble: 0, bass: 0, treble8vb: 1, bass8vb: 1, perc: 0 };

/** Een gespelde noot (zoals hij klinkt) op de balk. */
export function staffStep(s: Spelled, clef: Clef): number {
  return (s.octave + CLEF_SHIFT[clef]) * 7 + s.letter - BOTTOM[clef];
}

/** Terug: welke letter en welk octaaf (zoals het klinkt) bij een plek op de balk horen. */
export function stepLetter(step: number, clef: Clef): { letter: number; octave: number } {
  const d = step + BOTTOM[clef] - CLEF_SHIFT[clef] * 7;
  return { letter: ((d % 7) + 7) % 7, octave: Math.floor(d / 7) };
}

const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

/** De toonhoogte bij een plek op de balk in een toonsoort (met de voortekening, of met een eigen voorteken). */
export function pitchAtStep(step: number, clef: Clef, key: Key, alter?: number): number {
  const { letter, octave } = stepLetter(step, clef);
  return (octave + 1) * 12 + LETTER_PC[letter] + (alter ?? signatureAlters(key)[letter]);
}

/** De sleutels van een balk-soort; bij `auto` uit het gemiddelde van de toonhoogtes (onder E3 een F-sleutel). */
export function clefsFor(kind: StaffKind | undefined, pitches: number[]): Clef[] {
  switch (kind) {
    case "treble":
      return ["treble"];
    case "bass":
      return ["bass"];
    case "grand":
      return ["treble", "bass"];
    case "guitar":
      return ["treble8vb"];
    case "bassGuitar":
      return ["bass8vb"];
    case "drums":
      return ["perc"];
    default: {
      if (!pitches.length) return ["treble"];
      const avg = pitches.reduce((a, b) => a + b, 0) / pitches.length;
      return [avg < 52 ? "bass" : "treble"];
    }
  }
}

/** Bij twee balken (piano): de noten vanaf deze toonhoogte gaan naar de bovenste. */
export const GRAND_SPLIT = 60;

/** Plekken van de voortekening op de balk, in volgorde (kruisen F C G D A E B, mollen B E A D G C F). */
export function keySigSteps(key: Key, clef: Clef): { steps: number[]; sharps: boolean } {
  // Een percussiebalk heeft geen voortekening.
  if (clef === "perc") return { steps: [], sharps: false };
  const alters = signatureAlters(key);
  const sharps = alters.some((a) => a > 0);
  const order = sharps ? [3, 0, 4, 1, 5, 2, 6] : [6, 2, 5, 1, 4, 0, 3];
  // Op de G-sleutel: F5 C5 G5 D5 A4 E5 B4 en B4 E5 A4 D5 G4 C5 F4; de F-sleutel twee stappen lager.
  const treble = sharps ? [8, 5, 9, 6, 3, 7, 4] : [4, 7, 3, 6, 2, 5, 1];
  const down = clef === "bass" || clef === "bass8vb" ? 2 : 0;
  const steps: number[] = [];
  order.forEach((letter, i) => {
    if (alters[letter] !== 0) steps.push(treble[i] - down);
  });
  return { steps, sharps };
}

/** Stokrichting van een akkoord: op of boven de middelste lijn naar beneden. */
export const stemDown = (steps: number[]) => steps.length > 0 && (Math.min(...steps) + Math.max(...steps)) / 2 >= 4;

/** Hulplijnen voor een noot op deze plek: de lijnen onder de balk (-2, -4, ...) of erboven (10, 12, ...). */
export function ledgers(step: number): number[] {
  const out: number[] = [];
  for (let s = -2; s >= step; s -= 2) out.push(s);
  for (let s = 10; s <= step; s += 2) out.push(s);
  return out;
}

/**
 * De maten van een MIDI-blok, in kwartnoten vanaf het begin van zijn inhoud: elke maat van het stuk die het blok
 * raakt, met de maatsoort uit de tempokaart. Notatie begint altijd op een maatstreep.
 */
export function clipBars(clip: Pick<MidiClip, "start" | "bars" | "offset">, map: TimeMap): (ScoreBar & { bar: number })[] {
  const base = map.qAt(clip.start) - (clip.offset ?? 0) * BEATS_PER_BAR;
  const out: (ScoreBar & { bar: number })[] = [];
  const last = Math.ceil(clip.start + clip.bars - 1e-9);
  for (let b = Math.floor(clip.start + 1e-9); b < last; b++) {
    const { num, den } = map.meterAt(b);
    out.push({ bar: b, start: map.qAt(b) - base, len: map.quartersIn(b), num, den });
  }
  return out;
}
