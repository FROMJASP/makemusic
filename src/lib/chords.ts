// Volledige akkoordgrepen, niet alleen triads. Open vormen komen uit een tabel,
// alles daarbuiten wordt afgeleid van de twee verschuifbare barrévormen.

import { Chord, Key, noteName, parseNote, parseChord } from "./theory";

export type ShapeKey = "open" | "eShape" | "aShape" | "dim" | "compact";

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
  /**
   * Alleen de drieklank van een groter akkoord, bv. een gewone C-greep voor
   * Cadd9. Klinkt in de buurt maar is niet het hele akkoord; zeg dat erbij.
   */
  partial?: boolean;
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

  // Septiemakkoorden in de open stand. Per greep nagerekend wat er klinkt.
  A7:    { shape: "open", frets: [null, 0, 2, 0, 2, 0], fingers: [null, null, 2, null, 3, null] }, // A E G C# E
  Am7:   { shape: "open", frets: [null, 0, 2, 0, 1, 0], fingers: [null, null, 2, null, 1, null] }, // A E G C E
  Amaj7: { shape: "open", frets: [null, 0, 2, 1, 2, 0], fingers: [null, null, 2, 1, 3, null] }, // A E G# C# E
  B7:    { shape: "open", frets: [null, 2, 1, 2, 0, 2], fingers: [null, 2, 1, 3, null, 4] }, // B D# A B F#
  C7:    { shape: "open", frets: [null, 3, 2, 3, 1, 0], fingers: [null, 3, 2, 4, 1, null] }, // C E Bb C E
  Cmaj7: { shape: "open", frets: [null, 3, 2, 0, 0, 0], fingers: [null, 3, 2, null, null, null] }, // C E G B E
  D7:    { shape: "open", frets: [null, null, 0, 2, 1, 2], fingers: [null, null, null, 2, 1, 3] }, // D A C F#
  Dm7:   { shape: "open", frets: [null, null, 0, 2, 1, 1], fingers: [null, null, null, 2, 1, 1], barre: { fret: 1, from: 4, to: 5 } }, // D A C F
  Dmaj7: { shape: "open", frets: [null, null, 0, 2, 2, 2], fingers: [null, null, null, 1, 2, 3] }, // D A C# F#
  E7:    { shape: "open", frets: [0, 2, 0, 1, 0, 0], fingers: [null, 2, null, 1, null, null] }, // E B D G# B E
  Em7:   { shape: "open", frets: [0, 2, 0, 0, 0, 0], fingers: [null, 2, null, null, null, null] }, // E B D G B E
  Emaj7: { shape: "open", frets: [0, 2, 1, 1, 0, 0], fingers: [null, 3, 1, 2, null, null] }, // E B D# G# B E
  Fmaj7: { shape: "open", frets: [null, null, 3, 2, 1, 0], fingers: [null, null, 3, 2, 1, null] }, // F A C E
  G7:    { shape: "open", frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, null, null, null, 1] }, // G B D G B F
  Gmaj7: { shape: "open", frets: [3, 2, 0, 0, 0, 2], fingers: [3, 2, null, null, null, 1] }, // G B D G B F#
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

/** Wortelfret op de lage E-snaar en op de A-snaar, nooit nul (dan een octaaf hoger). */
const fretOn6 = (root: number) => ((root - 4) % 12 + 12) % 12 || 12;
const fretOn5 = (root: number) => ((root - 9) % 12 + 12) % 12 || 12;

/**
 * Verschuifbare septiemgrepen. Elke vorm is hier opgeschreven met wat hij
 * oplevert bij G (lage E, fret 3) of C (A-snaar, fret 3), zodat je hem op je
 * gitaar kunt naspelen.
 */
function seventhShapes(chord: Chord): Voicing[] {
  const e = fretOn6(chord.root);
  const a = fretOn5(chord.root);
  const out: Voicing[] = [];
  const push = (v: Omit<Voicing, "voices">) => out.push({ ...v, voices: countVoices(v.frets) });

  switch (chord.kind) {
    case "7":
      // G7: 3-5-3-4-3-3 = G D F B D G
      push({ shape: "eShape", frets: [e, e + 2, e, e + 1, e, e], fingers: [1, 3, 1, 2, 1, 1], barre: { fret: e, from: 0, to: 5 } });
      // C7: x-3-5-3-5-3 = C G Bb E G
      push({ shape: "aShape", frets: [null, a, a + 2, a, a + 2, a], fingers: [null, 1, 3, 1, 4, 1], barre: { fret: a, from: 1, to: 5 } });
      break;
    case "m7":
      // Gm7: 3-5-3-3-3-3 = G D F Bb D G
      push({ shape: "eShape", frets: [e, e + 2, e, e, e, e], fingers: [1, 3, 1, 1, 1, 1], barre: { fret: e, from: 0, to: 5 } });
      // Cm7: x-3-5-3-4-3 = C G Bb Eb G
      push({ shape: "aShape", frets: [null, a, a + 2, a, a + 1, a], fingers: [null, 1, 3, 1, 2, 1], barre: { fret: a, from: 1, to: 5 } });
      break;
    case "maj7":
      // Gmaj7: 3-x-4-4-3-x = G F# B D
      push({ shape: "compact", frets: [e, null, e + 1, e + 1, e, null], fingers: [1, null, 3, 4, 2, null] });
      // Cmaj7: x-3-5-4-5-3 = C G B E G
      push({ shape: "aShape", frets: [null, a, a + 2, a + 1, a + 2, a], fingers: [null, 1, 3, 2, 4, 1], barre: { fret: a, from: 1, to: 5 } });
      break;
    case "m7b5": {
      // Bm7b5: x-2-3-2-3-x = B F A D. Werkt ook op fret nul (Am7b5: x-0-1-0-1-x).
      const f = ((chord.root - 9) % 12 + 12) % 12;
      push({ shape: "compact", frets: [null, f, f + 1, f, f + 1, null], fingers: [null, 1, 3, 2, 4, null] });
      break;
    }
    case "dim7":
      // Bdim7: x-2-3-1-3-x = B F Ab D. Vraagt een fret onder de wortel, dus wortelfret >= 1.
      push({ shape: "compact", frets: [null, a, a + 1, a - 1, a + 1, null], fingers: [null, 2, 3, 1, 4, null] });
      // Gdim7: 3-x-2-3-2-x = G E Bb Db
      push({ shape: "compact", frets: [e, null, e - 1, e, e - 1, null], fingers: [2, null, 1, 3, 1, null] });
      break;
  }
  return out;
}

const tooHigh = (v: Voicing) => Math.max(...(v.frets.filter((f) => f !== null) as number[])) > 15;

/** Opent een greep als hij er staat, ongeacht de spelling (A# en Bb zijn dezelfde greep). */
function openShape(root: number, kind: string): OpenShape | undefined {
  return OPEN[noteName(root) + kind] ?? OPEN[noteName(root, { tonic: "F", mode: "major" }) + kind];
}

/**
 * Alle bruikbare grepen voor een akkoord, van laag naar hoog op de hals.
 * Eerst de open greep als die bestaat, daarna de verschuifbare vormen. Voor een
 * soort waar we nog geen eigen greep voor hebben (add9, 6, 9, ...) geven we de
 * drieklank-greep, gemarkeerd als `partial`, zodat het scherm kan zeggen dat er
 * noten ontbreken.
 */
export function voicingsFor(chord: Chord, key?: Key): Voicing[] {
  void key;
  const out: Voicing[] = [];
  const add = (v: Voicing) => {
    if (tooHigh(v)) return;
    if (out.some((o) => o.frets.join() === v.frets.join())) return;
    out.push(v);
  };

  if (chord.kind === "dim") {
    const d = diminished(chord.root);
    return d ? [d] : [];
  }

  if (chord.kind === "" || chord.kind === "m") {
    const minor = chord.kind === "m";
    const open = openShape(chord.root, chord.kind);
    if (open) add({ ...open, voices: countVoices(open.frets) });
    add(eShape(chord.root, minor));
    add(aShape(chord.root, minor));
    return out;
  }

  if (["7", "m7", "maj7", "m7b5", "dim7"].includes(chord.kind)) {
    const open = openShape(chord.root, chord.kind);
    if (open) add({ ...open, voices: countVoices(open.frets) });
    for (const v of seventhShapes(chord)) {
      if (v.frets.some((f) => f !== null && f < 0)) continue;
      add(v);
    }
    return out;
  }

  // Geen eigen greep: de drieklank eronder, eerlijk gemarkeerd.
  if (chord.quality === "maj" || chord.quality === "min") {
    const triad = parseChord(noteName(chord.root) + (chord.quality === "min" ? "m" : ""));
    if (triad) return voicingsFor(triad).map((v) => ({ ...v, partial: true }));
  }
  return [];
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
