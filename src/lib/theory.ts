// Muziektheorie-kern. Geen dependencies: alles draait op pitch classes (0-11).

export type Mode = "major" | "minor";

export interface Key {
  tonic: string; // "C", "Bb", "F#"
  mode: Mode;
}

export interface Chord {
  symbol: string; // zoals ingevoerd, bv. "Am7" of "C/E"
  root: number; // pitch class 0-11
  /** De grondtoon zoals hij geschreven is: "Eb", niet "D#". */
  rootName: string;
  /** Het geslacht van de drieklank eronder, voor trapanalyse en triads. */
  quality: Quality;
  bass: number | null; // pitch class van de bas bij een slash-akkoord
  /** Heeft het akkoord een septiem (kleine, grote of verminderde)? */
  seventh: boolean;
  /** Genormaliseerd achtervoegsel, bv. "maj7", "m7b5", "add9". "" is majeur. */
  kind: string;
  /** Halve tonen boven de grondtoon, in stapelvolgorde: 1, 3, 5, 7, 9, ... */
  intervals: number[];
}

export type Quality = "maj" | "min" | "dim" | "aug" | "sus2" | "sus4" | "power";

const PITCH: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** Toonsoorten met mollen in de voortekening, daar spellen we verhogingen als mollen. */
const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb", "d", "g", "c", "f", "bb", "eb"]);

export function noteName(pc: number, key?: Key): string {
  const useFlats = key
    ? FLAT_KEYS.has(key.mode === "major" ? key.tonic : key.tonic.toLowerCase()) ||
      key.tonic.includes("b")
    : false;
  return (useFlats ? FLAT_NAMES : SHARP_NAMES)[((pc % 12) + 12) % 12];
}

export function parseNote(name: string): number | null {
  const m = /^([A-Ga-g])([#b]*)$/.exec(name.trim());
  if (!m) return null;
  let pc = PITCH[m[1].toUpperCase()];
  for (const acc of m[2]) pc += acc === "#" ? 1 : -1;
  return ((pc % 12) + 12) % 12;
}

/**
 * Alle akkoordsoorten die de app kent, als intervallen boven de grondtoon.
 * Grote terts = 4, kleine terts = 3, reine kwint = 7, kleine septiem = 10,
 * grote septiem = 11, verminderde septiem = 9, none = 2, undecime = 5,
 * tredecime = 9. Een achtervoegsel dat hier niet staat wordt niet geraden:
 * dan geeft parseChord null, want een verkeerd akkoord is erger dan geen.
 */
const KINDS: Record<string, number[]> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  "5": [0, 7],
  "6": [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  "69": [0, 4, 7, 9, 2],
  "7": [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  mmaj7: [0, 3, 7, 11],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  aug7: [0, 4, 8, 10],
  augmaj7: [0, 4, 8, 11],
  "7b5": [0, 4, 6, 10],
  "7sus4": [0, 5, 7, 10],
  "7sus2": [0, 2, 7, 10],
  add9: [0, 4, 7, 2],
  madd9: [0, 3, 7, 2],
  add11: [0, 4, 7, 5],
  "9": [0, 4, 7, 10, 2],
  maj9: [0, 4, 7, 11, 2],
  m9: [0, 3, 7, 10, 2],
  "9sus4": [0, 5, 7, 10, 2],
  "11": [0, 4, 7, 10, 2, 5],
  m11: [0, 3, 7, 10, 2, 5],
  "13": [0, 4, 7, 10, 2, 9],
  maj13: [0, 4, 7, 11, 2, 9],
  m13: [0, 3, 7, 10, 2, 9],
  "7b9": [0, 4, 7, 10, 1],
  "7#9": [0, 4, 7, 10, 3],
  "7#11": [0, 4, 7, 10, 6],
  maj7s11: [0, 4, 7, 11, 6],
  "7b13": [0, 4, 7, 10, 8],
};

/** Andere schrijfwijzen voor dezelfde soort. */
const ALIASES: Record<string, string> = {
  maj: "", major: "",
  min: "m", minor: "m",
  sus: "sus4",
  add2: "add9", madd2: "madd9", add4: "add11",
  "7#5": "aug7", "+7": "aug7", "7+5": "aug7",
  "maj7#5": "augmaj7", "+maj7": "augmaj7",
  "7sus": "7sus4", "9sus": "9sus4",
  "ø": "m7b5", "ø7": "m7b5",
  "6/9": "69", "6add9": "69",
  "maj7#11": "maj7s11",
};

/**
 * Brengt een achtervoegsel terug tot een sleutel uit KINDS. Hoofdletter-M is
 * hier betekenisvol: CM7 is C grote septiem, Cm7 is C mineur septiem. Daarom
 * gaat het eerst langs de hoofdletters en pas daarna naar kleine letters.
 */
function normalizeKind(suffix: string): string | null {
  let s = suffix.replace(/[\s()]/g, "").replace(/Δ/g, "maj").replace(/°/g, "dim");
  // Eerst de hoofdletters, want daar zit betekenis in.
  if (s === "M") s = "";
  s = s.replace(/^mM(?:aj|AJ)?(?=\d)/, "mmaj");
  s = s.replace(/^M(?=\d)/, "maj");
  s = s.replace(/^M(?:aj|AJ)/, "maj");
  s = s.toLowerCase();
  s = s.replace(/^\+/, "aug").replace(/^-/, "m");
  if (s === "o") s = "dim";
  if (s === "o7") s = "dim7";
  if (s === "minor") s = "m";
  else if (s === "major" || s === "maj") s = "";
  else if (s.startsWith("minmaj")) s = "mmaj" + s.slice(6);
  else if (s.startsWith("min")) s = "m" + s.slice(3);
  if (s in ALIASES) s = ALIASES[s];
  return s in KINDS ? s : null;
}

function qualityOf(intervals: number[]): Quality {
  const has = (i: number) => intervals.includes(i);
  if (has(3) && has(6) && !has(7)) return "dim";
  if (has(4) && has(8) && !has(7)) return "aug";
  if (has(3)) return "min";
  if (has(4)) return "maj";
  if (has(2) && has(7)) return "sus2";
  if (has(5) && has(7)) return "sus4";
  return "power";
}

/**
 * Parseert een akkoordsymbool. We willen dat iemand kan typen zoals hij denkt
 * ("Am", "Cmaj7", "F#m7b5", "C/E", "Bbø", "Cadd9") zonder de app tegen te
 * komen, maar een soort die we niet kennen wordt niet geraden.
 */
export function parseChord(input: string): Chord | null {
  const raw = input.trim();
  if (!raw) return null;

  // "6/9" is geen slash-akkoord; alleen splitsen als er na de streep een noot staat.
  let main = raw;
  let bass: number | null = null;
  const slash = raw.lastIndexOf("/");
  if (slash > 0) {
    const after = parseNote(raw.slice(slash + 1));
    if (after !== null) {
      bass = after;
      main = raw.slice(0, slash);
    }
  }

  const m = /^([A-G][#b]*)(.*)$/.exec(main.trim()) ?? /^([a-g][#b]*)(.*)$/.exec(main.trim());
  if (!m) return null;
  const root = parseNote(m[1]);
  if (root === null) return null;

  const kind = normalizeKind(m[2].trim());
  if (kind === null) return null;
  const intervals = KINDS[kind];

  return {
    symbol: raw,
    root,
    rootName: m[1][0].toUpperCase() + m[1].slice(1),
    quality: qualityOf(intervals),
    bass,
    seventh: intervals.includes(10) || intervals.includes(11) || kind === "dim7",
    kind,
    intervals,
  };
}

/** Alle noten van een akkoord als pitch classes, in stapelvolgorde. */
export function chordTones(chord: Chord): number[] {
  return chord.intervals.map((i) => (chord.root + i) % 12);
}

/** Alleen de drieklank: grondtoon, terts (of sus-toon) en kwint. */
export function triadTones(chord: Chord): number[] {
  const third = chord.intervals.find((i) => i === 3 || i === 4) ??
    (chord.quality === "sus2" ? 2 : chord.quality === "sus4" ? 5 : null);
  const fifth = chord.intervals.find((i) => i === 6 || i === 7 || i === 8);
  if (third === null || third === undefined || fifth === undefined) return [];
  return [0, third, fifth].map((i) => (chord.root + i) % 12);
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
const MAJOR_QUALITIES: Quality[] = ["maj", "min", "min", "maj", "maj", "min", "dim"];
const MINOR_QUALITIES: Quality[] = ["min", "dim", "maj", "min", "min", "maj", "maj"];
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII"];

/** De zeven pitch classes van een toonsoort (mineur is natuurlijk mineur), vanaf de grondtoon. */
export function scalePitchClasses(key: Key): number[] {
  const tonic = parseNote(key.tonic) ?? 0;
  return (key.mode === "major" ? MAJOR_STEPS : MINOR_STEPS).map((s) => (tonic + s) % 12);
}

export interface Degree {
  numeral: string; // "I", "vi", "bVII", "V7"
  index: number | null; // 0-6 als het diatonisch is
  diatonic: boolean;
  borrowed: boolean; // wortel hoort bij de toonsoort, maar het geslacht wijkt af
}

/** De zeven diatonische akkoorden van een toonsoort. */
export function diatonicChords(key: Key): { numeral: string; root: number; quality: Quality }[] {
  const tonic = parseNote(key.tonic) ?? 0;
  const steps = key.mode === "major" ? MAJOR_STEPS : MINOR_STEPS;
  const qualities = key.mode === "major" ? MAJOR_QUALITIES : MINOR_QUALITIES;
  return steps.map((step, i) => ({
    numeral: formatNumeral(NUMERALS[i], qualities[i]),
    root: (tonic + step) % 12,
    quality: qualities[i],
  }));
}

/** Welk achtervoegsel bij welke stapel uit de toonladder hoort (halve tonen boven de grondtoon). */
const SUFFIX_BY_STACK: Record<string, string> = {
  "4,7": "", "3,7": "m", "3,6": "dim", "4,8": "aug",
  "4,7,11": "maj7", "3,7,10": "m7", "4,7,10": "7", "3,6,10": "m7b5", "3,6,9": "dim7",
};

/**
 * De zeven diatonische akkoorden als symbool om te kiezen, gestapeld in tertsen
 * uit de toonladder zelf en gespeld volgens de toonsoort (E#dim in F# majeur).
 * Met `sevenths` komt de septiem uit de ladder erbij. De trap komt uit
 * `analyzeChord`, dus hij staat er precies zo als elders in de app.
 */
export function diatonicSymbols(key: Key, sevenths = false): { numeral: string; symbol: string }[] {
  const names = scaleSpelling(key);
  const steps = key.mode === "major" ? MAJOR_STEPS : MINOR_STEPS;
  return steps.map((step, i) => {
    const up = (k: number) => (steps[(i + k) % 7] - step + 12) % 12;
    const stack = [up(2), up(4), ...(sevenths ? [up(6)] : [])].join(",");
    const symbol = names[i] + SUFFIX_BY_STACK[stack];
    const chord = parseChord(symbol);
    return { numeral: chord ? analyzeChord(chord, key).numeral : "?", symbol };
  });
}

function formatNumeral(numeral: string, quality: Quality): string {
  if (quality === "min") return numeral.toLowerCase();
  if (quality === "dim") return numeral.toLowerCase() + "°";
  if (quality === "aug") return numeral + "+";
  return numeral;
}

/** Wat er achter het trapcijfer komt, per akkoordsoort. */
const NUMERAL_SUFFIX: Record<string, string> = {
  "5": "5", sus2: "sus2", sus4: "sus4",
  "6": "6", m6: "6", "69": "6/9",
  "7": "7", maj7: "maj7", m7: "7", mmaj7: "(maj7)", m7b5: "7", dim7: "7",
  aug7: "7", augmaj7: "maj7", "7b5": "7b5", "7sus4": "7sus4", "7sus2": "7sus2",
  add9: "add9", madd9: "add9", add11: "add11",
  "9": "9", maj9: "maj9", m9: "9", "9sus4": "9sus4",
  "11": "11", m11: "11", "13": "13", maj13: "maj13", m13: "13",
  "7b9": "7b9", "7#9": "7#9", "7#11": "7#11", maj7s11: "maj7#11", "7b13": "7b13",
};

/**
 * Een wortel die niet in de toonladder zit, krijgt een verlaagde of verhoogde
 * trap. Welke van de twee is een afspraak; dit zijn de gangbare: in majeur bII,
 * bIII, #IV, bVI, bVII; in mineur bII, #III, #IV, #VI, #VII (de verhoogde zes
 * en zeven uit melodisch en harmonisch mineur).
 */
const CHROMATIC: Record<Mode, Record<number, string>> = {
  major: { 1: "bII", 3: "bIII", 6: "#IV", 8: "bVI", 10: "bVII" },
  minor: { 1: "bII", 4: "#III", 6: "#IV", 9: "#VI", 11: "#VII" },
};

function numeralFor(base: string, chord: Chord): string {
  if (chord.kind === "m7b5") return base.toLowerCase() + "ø7";
  return formatNumeral(base, chord.quality) + (NUMERAL_SUFFIX[chord.kind] ?? "");
}

/**
 * Bepaalt de functie van een akkoord binnen een toonsoort. Diatonisch betekent
 * hier: elke noot van het akkoord zit in de toonladder. Dus G7 is diatonisch in
 * C majeur, Gmaj7 niet (F# hoort er niet in).
 */
export function analyzeChord(chord: Chord, key: Key): Degree {
  const tonic = parseNote(key.tonic) ?? 0;
  const steps = key.mode === "major" ? MAJOR_STEPS : MINOR_STEPS;
  const interval = ((chord.root - tonic) % 12 + 12) % 12;
  const inScale = chordTones(chord).every((pc) => steps.includes(((pc - tonic) % 12 + 12) % 12));

  const idx = steps.indexOf(interval);
  if (idx >= 0) {
    return { numeral: numeralFor(NUMERALS[idx], chord), index: idx, diatonic: inScale, borrowed: !inScale };
  }

  return {
    numeral: numeralFor(CHROMATIC[key.mode][interval], chord),
    index: null,
    diatonic: false,
    borrowed: false,
  };
}

/** Normaliseert een cijfer voor vergelijking: "V7", "V9" en "V" zijn dezelfde functie. */
export function baseNumeral(numeral: string): string {
  const m = /^([b#]?)([IViv]+)([°ø+]?)/.exec(numeral);
  if (!m) return numeral;
  return m[1] + m[2] + (m[3] === "ø" ? "°" : m[3]);
}

/** Transponeert een akkoordsymbool naar een andere toonsoort. */
export function transposeChord(symbol: string, from: Key, to: Key): string {
  const chord = parseChord(symbol);
  if (!chord) return symbol;
  const delta = ((parseNote(to.tonic) ?? 0) - (parseNote(from.tonic) ?? 0) + 12) % 12;
  const newRoot = noteName((chord.root + delta) % 12, to);
  const suffix = chord.symbol.split("/")[0].replace(/^[A-Ga-g][#b]*/, "");
  const bass = chord.bass !== null ? "/" + noteName((chord.bass + delta) % 12, to) : "";
  return newRoot + suffix + bass;
}

export const KEY_CHOICES: string[] = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];

export function keyLabel(key: Key, words: { major: string; minor: string }): string {
  return `${key.tonic} ${key.mode === "major" ? words.major : words.minor}`;
}

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

/**
 * De juiste spelling van een toonladder: elke lettername komt precies één keer
 * voor. Daardoor krijgt F# majeur een E# en Eb mineur een Cb, in plaats van
 * twee noten met dezelfde letter. Zonder dit staat er in F# majeur zowel F# als
 * F, en dat leest als een fout.
 */
export function scaleSpelling(key: Key): string[] {
  const tonicPc = parseNote(key.tonic) ?? 0;
  const letterIdx = LETTERS.indexOf(key.tonic[0].toUpperCase());
  const steps = key.mode === "major" ? MAJOR_STEPS : MINOR_STEPS;

  return steps.map((step, i) => {
    const letter = LETTERS[(letterIdx + i) % 7];
    const target = (tonicPc + step) % 12;
    let diff = (target - LETTER_PC[LETTERS.indexOf(letter)] + 12) % 12;
    if (diff > 6) diff -= 12;
    const accidental = diff > 0 ? "#".repeat(diff) : "b".repeat(-diff);
    return letter + accidental;
  });
}

/** Pitch class naar naam volgens de spelling van de toonsoort. */
export function scaleNoteName(pc: number, key: Key): string | null {
  const spelled = scaleSpelling(key);
  const hit = spelled.find((name) => parseNote(name) === ((pc % 12) + 12) % 12);
  return hit ?? null;
}

/**
 * Welke trap (1 tot en met 7) een interval in dit akkoord is. Bijna altijd
 * volgt dat uit het interval, maar een paar halve tonen hangen af van de rest:
 * 3 is de kleine terts, behalve in een 7#9 waar er al een grote terts is; 9 is
 * de sext, behalve in dim7 waar het de verminderde septiem is.
 */
export function degreeOf(interval: number, chord: Chord): number {
  const has = (i: number) => chord.intervals.includes(i);
  switch (interval) {
    case 0: return 1;
    case 1: case 2: return 2;
    case 3: return has(4) ? 2 : 3;
    case 4: return 3;
    case 5: return 4;
    case 6: return has(7) ? 4 : 5;
    case 7: return 5;
    case 8: return has(7) ? 6 : 5;
    case 9: return chord.kind === "dim7" ? 7 : 6;
    default: return 7;
  }
}

/**
 * De noten van een akkoord met de juiste letters: elke trap zijn eigen letter
 * vanaf de grondtoon. Ebmaj7 is Eb G Bb D, Fdim7 is F Ab Cb Ebb.
 */
export function chordSpelling(chord: Chord): string[] {
  const rootLetter = LETTERS.indexOf(chord.rootName[0]);
  return chord.intervals.map((interval) => {
    const letter = LETTERS[(rootLetter + degreeOf(interval, chord) - 1) % 7];
    const target = (chord.root + interval) % 12;
    let diff = (target - LETTER_PC[LETTERS.indexOf(letter)] + 12) % 12;
    if (diff > 6) diff -= 12;
    return letter + (diff > 0 ? "#".repeat(diff) : "b".repeat(-diff));
  });
}
