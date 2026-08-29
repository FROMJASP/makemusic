// Het CAGED-systeem: vijf vormen die samen de hele hals afdekken. Elke vorm
// heeft een wortel op een vaste snaar, en ze volgen elkaar altijd in dezelfde
// volgorde op. Wie dat doorheeft, ziet de hals als een keten in plaats van
// losse blokken.

import { Key, parseNote, noteName, scaleNoteName, diatonicChords } from "./theory";

export const TUNING = [40, 45, 50, 55, 59, 64]; // laag naar hoog
export const FRETS = 15;

export type CagedShape = "C" | "A" | "G" | "E" | "D";
export const CAGED_ORDER: CagedShape[] = ["C", "A", "G", "E", "D"];

export interface CagedBox {
  shape: CagedShape;
  /** Snaarnummer waarop de grondtoon van deze vorm ligt (6 = laagste). */
  rootString: number;
  rootFret: number;
  from: number;
  to: number;
}

/**
 * De vijf posities voor een toonsoort. C en A hangen aan de A-snaar, G en E aan
 * de lage E-snaar, D aan de D-snaar. De vorm ligt onder of boven zijn wortel.
 */
export function cagedBoxes(key: Key): CagedBox[] {
  const t = parseNote(key.tonic) ?? 0;
  const on5 = ((t - 9) % 12 + 12) % 12; // A-snaar
  const on6 = ((t - 4) % 12 + 12) % 12; // lage E-snaar
  const on4 = ((t - 2) % 12 + 12) % 12; // D-snaar

  const raw: CagedBox[] = [
    { shape: "C", rootString: 5, rootFret: on5, from: on5 - 3, to: on5 },
    { shape: "A", rootString: 5, rootFret: on5, from: on5, to: on5 + 3 },
    { shape: "G", rootString: 6, rootFret: on6, from: on6 - 3, to: on6 },
    { shape: "E", rootString: 6, rootFret: on6, from: on6, to: on6 + 3 },
    { shape: "D", rootString: 4, rootFret: on4, from: on4, to: on4 + 3 },
  ];

  // Vormen die onder de nul zakken schuiven een octaaf omhoog, zodat ze op de
  // hals blijven en de keten netjes oploopt.
  return raw
    .map((b) => (b.from < 0 ? { ...b, rootFret: b.rootFret + 12, from: b.from + 12, to: b.to + 12 } : b))
    .sort((a, b) => a.from - b.from);
}

export interface FretNote {
  string: number; // 6 = laagste
  fret: number;
  pc: number;
  name: string;
  /** 1 tot 7 binnen de toonsoort, of null als de noot er niet in zit. */
  degree: number | null;
  isRoot: boolean;
  /** Zit deze noot in de tonica-drieklank? */
  inTonic: boolean;
}

/**
 * Rijnummer van een snaar in een halsdiagram: 0 is bovenaan. Gitaardiagrammen
 * tekenen de hoge E bovenaan, dus snaar 1 hoort op rij 0 en de lage E onderaan.
 * Dit stond een keer omgekeerd, waardoor elke rij de noten van een andere snaar
 * liet zien; vandaar dat het nu een eigen functie is met een test erop.
 */
export function stringRow(string: number): number {
  return string - 1;
}

export const STRING_NAMES_TOP_DOWN = ["E", "B", "G", "D", "A", "E"];

export function fretboardNotes(key: Key): FretNote[] {
  const tonic = parseNote(key.tonic) ?? 0;
  const steps = key.mode === "major" ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  const triad = key.mode === "major" ? [0, 4, 7] : [0, 3, 7];
  const out: FretNote[] = [];

  for (let s = 0; s < 6; s++) {
    for (let f = 0; f <= FRETS; f++) {
      const pc = (TUNING[s] + f) % 12;
      const interval = ((pc - tonic) % 12 + 12) % 12;
      const idx = steps.indexOf(interval);
      out.push({
        string: 6 - s,
        fret: f,
        pc,
        // Noten uit de toonsoort krijgen de spelling van die toonsoort.
        name: scaleNoteName(pc, key) ?? noteName(pc, key),
        degree: idx >= 0 ? idx + 1 : null,
        isRoot: interval === 0,
        inTonic: triad.includes(interval),
      });
    }
  }
  return out;
}

/** De akkoordsymbolen van de toonsoort, voor de legenda onder de hals. */
export function keyChordSymbols(key: Key): string[] {
  return diatonicChords(key).map((d) => noteName(d.root, key) + (d.quality === "min" ? "m" : d.quality === "dim" ? "dim" : ""));
}
