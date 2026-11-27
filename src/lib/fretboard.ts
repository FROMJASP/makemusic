// Vertaalt akkoorden naar echte grepen op de hals. Dit is wat de app van een
// theorie-quiz een gitaartool maakt: je ziet waar je vingers heen moeten.

import { Chord, triadTones, noteName, Key } from "./theory";

/** Standaardstemming, laag naar hoog, als MIDI-nummers. Snaar 6 = index 0. */
export const STANDARD_TUNING = [40, 45, 50, 55, 59, 64];

export type StringSet = "1-3" | "2-4" | "3-5" | "4-6";
export type Inversion = 0 | 1 | 2; // grondligging, 1e omkering, 2e omkering

/** Snaar-indices (in STANDARD_TUNING) per set, laag naar hoog. */
const STRING_SETS: Record<StringSet, number[]> = {
  "4-6": [0, 1, 2], // E A D
  "3-5": [1, 2, 3], // A D G
  "2-4": [2, 3, 4], // D G B
  "1-3": [3, 4, 5], // G B E
};

export interface TriadShape {
  stringSet: StringSet;
  inversion: Inversion;
  /** Fret per snaar, laag naar hoog. Parallel aan STRING_SETS[stringSet]. */
  frets: number[];
  /** Snaarnummers zoals gitaristen tellen (6 = laagste). */
  strings: number[];
  notes: string[];
  lowestFret: number;
  bassNote: string;
}

/**
 * Berekent de greep voor een triad in een gegeven omkering op een snarenset.
 * Zoekt de meest speelbare positie: laagste greep waarbij de spreiding <= 4 frets is.
 */
export function triadShape(
  chord: Chord,
  inversion: Inversion,
  stringSet: StringSet,
  key?: Key,
  preferAboveFret = 0,
): TriadShape | null {
  const tones = triadTones(chord);
  if (tones.length < 3) return null;

  // Omkering bepaalt welke akkoordtoon onderin ligt.
  const ordered = [...tones.slice(inversion), ...tones.slice(0, inversion)];
  const stringIdx = STRING_SETS[stringSet];

  let best: TriadShape | null = null;

  for (let start = preferAboveFret; start <= 15; start++) {
    const frets: number[] = [];
    let ok = true;

    for (let i = 0; i < 3; i++) {
      const open = STANDARD_TUNING[stringIdx[i]] % 12;
      const target = ordered[i];
      // Laagste fret >= start die deze noot geeft.
      let fret = ((target - open) % 12 + 12) % 12;
      while (fret < start) fret += 12;
      if (fret > 17) { ok = false; break; }
      frets.push(fret);
    }
    if (!ok) continue;

    const spread = Math.max(...frets) - Math.min(...frets);
    if (spread > 4) continue;

    // Noten moeten oplopen in toonhoogte, anders is het geen echte omkering.
    const pitches = frets.map((f, i) => STANDARD_TUNING[stringIdx[i]] + f);
    if (pitches[0] >= pitches[1] || pitches[1] >= pitches[2]) continue;

    best = {
      stringSet,
      inversion,
      frets,
      strings: stringIdx.map((s) => 6 - s),
      notes: ordered.map((t) => noteName(t, key)),
      lowestFret: Math.min(...frets),
      bassNote: noteName(ordered[0], key),
    };
    break;
  }

  return best;
}

/** Hoogste fret die we op de hals tekenen. */
export const NECK_FRETS = 15;

/**
 * Alle posities van een drieklank op een snarenset, in alle omkeringen, van
 * laag naar hoog op de hals. Elke omkering komt eens per twaalf frets terug.
 */
export function allTriadShapes(chord: Chord, stringSet: StringSet, key?: Key): TriadShape[] {
  const out: TriadShape[] = [];
  for (const inversion of [0, 1, 2] as Inversion[]) {
    let from = 0;
    for (;;) {
      const t = triadShape(chord, inversion, stringSet, key, from);
      if (!t || Math.max(...t.frets) > NECK_FRETS) break;
      out.push(t);
      from = t.lowestFret + 1;
    }
  }
  return out.sort((a, b) => a.lowestFret - b.lowestFret || Math.max(...a.frets) - Math.max(...b.frets));
}

export const INVERSION_LABELS: Record<Inversion, string> = {
  0: "grondligging",
  1: "1e omkering",
  2: "2e omkering",
};

export const STRING_SET_LABELS: Record<StringSet, string> = {
  "1-3": "snaren 1-2-3 (hoog)",
  "2-4": "snaren 2-3-4",
  "3-5": "snaren 3-4-5",
  "4-6": "snaren 4-5-6 (laag)",
};

export const STRING_SETS_ORDER: StringSet[] = ["1-3", "2-4", "3-5", "4-6"];
