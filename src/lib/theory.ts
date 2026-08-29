// Muziektheorie-kern. Geen dependencies: alles draait op pitch classes (0-11).

export type Mode = "major" | "minor";

export interface Key {
  tonic: string; // "C", "Bb", "F#"
  mode: Mode;
}

export interface Chord {
  symbol: string; // zoals ingevoerd, bv. "Am7" of "C/E"
  root: number; // pitch class 0-11
  quality: Quality;
  bass: number | null; // pitch class van de bas bij een slash-akkoord
  seventh: boolean;
}

export type Quality = "maj" | "min" | "dim" | "aug" | "sus2" | "sus4";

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
 * Parseert een akkoordsymbool. Bewust tolerant: we willen dat iemand kan typen
 * zoals hij denkt ("Am", "AM7", "F#m7b5", "C/E") zonder de app tegen te komen.
 */
export function parseChord(input: string): Chord | null {
  const raw = input.trim();
  if (!raw) return null;

  const [main, bassPart] = raw.split("/");
  const m = /^([A-Ga-g][#b]*)(.*)$/.exec(main.trim());
  if (!m) return null;

  const root = parseNote(m[1]);
  if (root === null) return null;

  const suffix = m[2].trim();
  const bass = bassPart ? parseNote(bassPart) : null;

  let quality: Quality = "maj";
  const s = suffix.toLowerCase();

  if (/^(dim|°|o)/.test(s) || /^m?7?b5/.test(s)) quality = "dim";
  else if (/^(aug|\+)/.test(s)) quality = "aug";
  else if (/^sus2/.test(s)) quality = "sus2";
  else if (/^sus4?/.test(s)) quality = "sus4";
  else if (/^(min|m)(?!aj)/.test(s)) quality = "min";
  else quality = "maj";

  const seventh = /7|9|11|13/.test(s);

  return { symbol: raw, root, quality, bass: bass ?? null, seventh };
}

/** De drie (of vier) noten van een akkoord als pitch classes. */
export function chordTones(chord: Chord): number[] {
  const intervals: Record<Quality, number[]> = {
    maj: [0, 4, 7],
    min: [0, 3, 7],
    dim: [0, 3, 6],
    aug: [0, 4, 8],
    sus2: [0, 2, 7],
    sus4: [0, 5, 7],
  };
  const tones = intervals[chord.quality].map((i) => (chord.root + i) % 12);
  if (chord.seventh) {
    const seventhInterval = chord.quality === "maj" ? 10 : chord.quality === "dim" ? 9 : 10;
    tones.push((chord.root + seventhInterval) % 12);
  }
  return tones;
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
const MAJOR_QUALITIES: Quality[] = ["maj", "min", "min", "maj", "maj", "min", "dim"];
const MINOR_QUALITIES: Quality[] = ["min", "dim", "maj", "min", "min", "maj", "maj"];
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII"];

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

function formatNumeral(numeral: string, quality: Quality): string {
  if (quality === "min") return numeral.toLowerCase();
  if (quality === "dim") return numeral.toLowerCase() + "°";
  if (quality === "aug") return numeral + "+";
  return numeral;
}

/** Bepaalt de functie van een akkoord binnen een toonsoort. */
export function analyzeChord(chord: Chord, key: Key): Degree {
  const tonic = parseNote(key.tonic) ?? 0;
  const steps = key.mode === "major" ? MAJOR_STEPS : MINOR_STEPS;
  const qualities = key.mode === "major" ? MAJOR_QUALITIES : MINOR_QUALITIES;
  const interval = ((chord.root - tonic) % 12 + 12) % 12;

  const idx = steps.indexOf(interval);
  if (idx >= 0) {
    const expected = qualities[idx];
    const matches = expected === chord.quality ||
      (chord.quality === "sus2" || chord.quality === "sus4"); // sus telt als functioneel gelijk
    const numeral = formatNumeral(NUMERALS[idx], matches ? expected : chord.quality) +
      (chord.seventh ? "7" : "");
    return { numeral, index: idx, diatonic: matches, borrowed: !matches };
  }

  // Niet-diatonische wortel: benoem als verlaagde/verhoogde trap.
  const below = steps.reduce((acc, s, i) => (s < interval ? i : acc), 0);
  const numeral = "b" + NUMERALS[(below + 1) % 7];
  return {
    numeral: formatNumeral(numeral, chord.quality) + (chord.seventh ? "7" : ""),
    index: null,
    diatonic: false,
    borrowed: false,
  };
}

/** Normaliseert een cijfer voor vergelijking: "V7" en "V" zijn dezelfde functie. */
export function baseNumeral(numeral: string): string {
  return numeral.replace(/[0-9]/g, "");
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
