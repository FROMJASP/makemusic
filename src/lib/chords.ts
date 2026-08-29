// Volledige akkoordgrepen, niet alleen triads. Open vormen komen uit een tabel,
// alles daarbuiten wordt afgeleid van de twee verschuifbare barrévormen.

import { Chord, Key, noteName, parseNote } from "./theory";

export type ShapeKey = "open" | "eShape" | "aShape" | "dim";

export interface Voicing {
  /** Sleutel van de greepvorm; de tekst komt uit het woordenboek. */
  shape: ShapeKey;
  /** Zes snaren, laag naar hoog. null = niet aanslaan, 0 = los. */
  frets: (number | null)[];
  /** Vingers 1 tot 4, of null voor los/gedempt. */
  fingers: (number | null)[];
  barre?: { fret: number; from: number; to: number };
  /** Aantal klinkende noten. */
  voices: number;
}

type OpenShape = Omit<Voicing, "voices">;

/** De open grepen die iedere gitarist als eerste leert. */
const OPEN: Record<string, OpenShape> = {
  C:   { shape: "open", frets: [null, 3, 2, 0, 1, 0], fingers: [null, 3, 2, null, 1, null] },
  Cm:  { shape: "aShape", frets: [null, 3, 5, 5, 4, 3], fingers: [null, 1, 3, 4, 2, 1], barre: { fret: 3, from: 1, to: 5 } },
  D:   { shape: "open", frets: [null, null, 0, 2, 3, 2], fingers: [null, null, null, 1, 3, 2] },
  Dm:  { shape: "open", frets: [null, null, 0, 2, 3, 1], fingers: [null, null, null, 2, 3, 1] },
  E:   { shape: "open", frets: [0, 2, 2, 1, 0, 0], fingers: [null, 2, 3, 1, null, null] },
  Em:  { shape: "open", frets: [0, 2, 2, 0, 0, 0], fingers: [null, 2, 3, null, null, null] },
  F:   { shape: "eShape", frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], barre: { fret: 1, from: 0, to: 5 } },
  Fm:  { shape: "eShape", frets: [1, 3, 3, 1, 1, 1], fingers: [1, 3, 4, 1, 1, 1], barre: { fret: 1, from: 0, to: 5 } },
  G:   { shape: "open", frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, null, null, null, 3] },
  Gm:  { shape: "eShape", frets: [3, 5, 5, 3, 3, 3], fingers: [1, 3, 4, 1, 1, 1], barre: { fret: 3, from: 0, to: 5 } },
  A:   { shape: "open", frets: [null, 0, 2, 2, 2, 0], fingers: [null, null, 1, 2, 3, null] },
  Am:  { shape: "open", frets: [null, 0, 2, 2, 1, 0], fingers: [null, null, 2, 3, 1, null] },
  B:   { shape: "aShape", frets: [null, 2, 4, 4, 4, 2], fingers: [null, 1, 2, 3, 4, 1], barre: { fret: 2, from: 1, to: 5 } },
  Bm:  { shape: "aShape", frets: [null, 2, 4, 4, 3, 2], fingers: [null, 1, 3, 4, 2, 1], barre: { fret: 2, from: 1, to: 5 } },
};

/** Bestaat er een open greep voor dit akkoord? Bepaalt hoe fijn een toonsoort
 * op gitaar ligt: open snaren klinken voller en zijn makkelijker te spelen. */
export function hasOpenShape(name: string): boolean {
  return OPEN[name]?.shape === "open";
}

/** Verminderd akkoord: compacte greep op vier snaren. */
function diminished(root: number): Voicing | null {
  // Wortel op de A-snaar. Boven de wortel volgen de kwint, het octaaf en de terts:
  // A=n geeft de grondtoon, D=n+1 de verminderde kwint, G=n+2 het octaaf en
  // B=n+1 de kleine terts. Voor B levert dat de bekende greep x-2-3-4-3-x op.
  const fret = ((root - 9) % 12 + 12) % 12; // A-snaar is pitch class 9
  return {
    shape: "dim",
    frets: [null, fret, fret + 1, fret + 2, fret + 1, null],
    fingers: [null, 1, 2, 4, 3, null],
    voices: 4,
  };
}

/** E-vorm barré: wortel op de lage E-snaar. */
function eShape(root: number, minor: boolean): Voicing {
  const f = ((root - 4) % 12 + 12) % 12 || 12; // lage E is pitch class 4
  return {
    shape: "eShape",
    frets: minor ? [f, f + 2, f + 2, f, f, f] : [f, f + 2, f + 2, f + 1, f, f],
    fingers: minor ? [1, 3, 4, 1, 1, 1] : [1, 3, 4, 2, 1, 1],
    barre: { fret: f, from: 0, to: 5 },
    voices: 6,
  };
}

/** A-vorm barré: wortel op de A-snaar. */
function aShape(root: number, minor: boolean): Voicing {
  const f = ((root - 9) % 12 + 12) % 12 || 12;
  return {
    shape: "aShape",
    frets: minor ? [null, f, f + 2, f + 2, f + 1, f] : [null, f, f + 2, f + 2, f + 2, f],
    fingers: minor ? [null, 1, 3, 4, 2, 1] : [null, 1, 2, 3, 4, 1],
    barre: { fret: f, from: 1, to: 5 },
    voices: 5,
  };
}

function countVoices(frets: (number | null)[]): number {
  return frets.filter((f) => f !== null).length;
}

/**
 * Alle bruikbare grepen voor een akkoord, van laag naar hoog op de hals.
 * Eerst de open greep als die bestaat, daarna de twee barrévormen.
 */
export function voicingsFor(chord: Chord, key?: Key): Voicing[] {
  const minor = chord.quality === "min";
  const name = noteName(chord.root, key) + (minor ? "m" : "");
  const out: Voicing[] = [];

  if (chord.quality === "dim") {
    const d = diminished(chord.root);
    return d ? [d] : [];
  }
  if (chord.quality !== "maj" && chord.quality !== "min") {
    // sus en aug laten we voorlopig aan de triad-diagrammen over.
    return [];
  }

  const open = OPEN[name];
  if (open) out.push({ ...open, voices: countVoices(open.frets) });

  for (const v of [eShape(chord.root, minor), aShape(chord.root, minor)]) {
    // Niet dezelfde greep twee keer tonen.
    if (out.some((o) => o.frets.join() === v.frets.join())) continue;
    if (Math.max(...(v.frets.filter((f) => f !== null) as number[])) > 15) continue;
    out.push(v);
  }

  return out;
}

/** De klinkende noten van een greep, laag naar hoog. */
export function voicingNotes(v: Voicing, key?: Key): string[] {
  const tuning = [40, 45, 50, 55, 59, 64];
  return v.frets
    .map((f, i) => (f === null ? null : noteName((tuning[i] + f) % 12, key)))
    .filter((n): n is string => n !== null);
}

export function transposeName(root: string, semitones: number, key?: Key): string {
  const pc = parseNote(root);
  return pc === null ? root : noteName((pc + semitones) % 12, key);
}
