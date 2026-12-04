// Drumnotatie (stap 9 van docs/notatie.md): een percussiebalk met een plek en een kop per klank uit de General MIDI-map
// (zoals Guitar Pro, MuseScore en Sibelius ze standaard zetten). De voeten (bassdrum, hihat met de voet) in stem 2 met de
// steeltjes omlaag, de handen in stem 1. Geen React; controles met de hand uitgeschreven in scripts/verify-drumscore.ts.
//
// Plekken zijn `step`s zoals op de G-sleutel: 0 de onderste lijn (E4), 8 de bovenste (F5).

export type DrumHead = "normal" | "x" | "circleX" | "diamond";

export interface DrumPlace {
  step: number;
  head: DrumHead;
  /** Open hihat: een rondje boven de noot. */
  open?: boolean;
  /** Stem: 2 voor de voeten. */
  voice: 1 | 2;
}

const P = (step: number, head: DrumHead = "normal", voice: 1 | 2 = 1, open = false): DrumPlace => ({ step, head, voice, ...(open ? { open } : {}) });

/** GM-noot naar plek op de balk. */
export const DRUM_PLACES: Record<number, DrumPlace> = {
  35: P(1, "normal", 2), // Acoustic Bass Drum: F4
  36: P(1, "normal", 2), // Bass Drum: F4
  37: P(5, "circleX"), // Side Stick: C5
  38: P(5), // Snare: C5
  39: P(5, "x"), // Hand Clap
  40: P(5), // Electric Snare
  41: P(2), // Low Floor Tom: G4
  42: P(9, "x"), // Closed Hi-Hat: G5
  43: P(3), // High Floor Tom: A4
  44: P(-1, "x", 2), // Pedal Hi-Hat: D4
  45: P(4), // Low Tom: B4
  46: P(9, "x", 1, true), // Open Hi-Hat: G5 met rondje
  47: P(6), // Low-Mid Tom: D5
  48: P(6), // Hi-Mid Tom: D5
  49: P(10, "x"), // Crash 1: A5
  50: P(7), // High Tom: E5
  51: P(8, "x"), // Ride 1: F5
  52: P(11, "x"), // China: B5
  53: P(8, "diamond"), // Ride Bell: F5
  54: P(7, "x"), // Tambourine: E5
  55: P(11, "x"), // Splash: B5
  56: P(7, "diamond"), // Cowbell: E5
  57: P(10, "x"), // Crash 2: A5
  59: P(8, "x"), // Ride 2: F5
};

/** Een klank zonder vaste plek: midden op de balk, met een x. */
const OTHER: DrumPlace = P(4, "x");
export const drumPlace = (pitch: number): DrumPlace => DRUM_PLACES[pitch] ?? OTHER;

/** Terug: de klank voor een plek op de balk (klikken in de editor, een MusicXML-noot zonder instrument). */
const AT_STEP: Record<number, number> = { [-1]: 44, 1: 36, 2: 41, 3: 43, 4: 45, 5: 38, 6: 48, 7: 50, 8: 51, 9: 42, 10: 49, 11: 55 };
export function drumAtStep(step: number): number {
  if (AT_STEP[step] !== undefined) return AT_STEP[step];
  // Anders de dichtstbijzijnde plek met een klank; even ver: de hogere (E4 is de bassdrum, niet de hihat met de voet).
  const steps = Object.keys(AT_STEP).map(Number).sort((x, y) => y - x);
  const near = steps.reduce((a, b) => (Math.abs(b - step) < Math.abs(a - step) ? b : a));
  return AT_STEP[near];
}

/** Een plek hoger of lager (pijltjes in de editor): de klank van de volgende plek met een klank. */
export function drumStepMove(pitch: number, d: number): number {
  const steps = Object.keys(AT_STEP).map(Number).sort((a, b) => a - b);
  const here = drumPlace(pitch).step;
  const next = d > 0 ? steps.find((s) => s > here) : [...steps].reverse().find((s) => s < here);
  return next === undefined ? pitch : AT_STEP[next];
}

/** Namen voor MusicXML (`instrument-name`). */
export const DRUM_NAMES: Record<number, string> = {
  35: "Acoustic Bass Drum", 36: "Bass Drum", 37: "Side Stick", 38: "Snare", 39: "Hand Clap", 40: "Electric Snare",
  41: "Low Floor Tom", 42: "Closed Hi-Hat", 43: "High Floor Tom", 44: "Pedal Hi-Hat", 45: "Low Tom", 46: "Open Hi-Hat",
  47: "Low-Mid Tom", 48: "Hi-Mid Tom", 49: "Crash Cymbal", 50: "High Tom", 51: "Ride Cymbal", 52: "Chinese Cymbal",
  53: "Ride Bell", 54: "Tambourine", 55: "Splash Cymbal", 56: "Cowbell", 57: "Crash Cymbal 2", 59: "Ride Cymbal 2",
};
