// Drumnotatie (stap 9 van docs/notatie.md): een percussiebalk met een plek en een kop per klank uit de General MIDI-map
// (zoals Guitar Pro, MuseScore en Sibelius ze standaard zetten). De voeten (bassdrum, hihat met de voet) in stem 2 met de
// steeltjes omlaag, de handen in stem 1. Geen React; controles met de hand uitgeschreven in scripts/verify-drumscore.ts.
//
// Plekken zijn `step`s zoals op de G-sleutel: 0 de onderste lijn (E4), 8 de bovenste (F5).

import { clipPhase, padNote, patternBars, type DrumClip, type DrumKit } from "../drums";
import type { TimeMap } from "../tempoMap";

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

// ---------------------------------------------------------------- ghost notes, flams, rolls (notatielijst 3 stap 3)
// Wat je hoort blijft gewone MIDI: een flam is een zachte slag vlak voor de echte, een roll een reeks snelle slagen. De
// notatie leest ze eruit (`drumGestures`), zoals een drummer ze schrijft: een voorslag met een streepje, tremolostrepen op
// de steel, een kop tussen haakjes voor een zachte slag.

/** Aanslag tot en met deze waarde is een ghost note (kop tussen haakjes). */
export const GHOST_VEL = 40;
/** Een voorslag ligt hooguit zoveel kwartnoten voor de slag (een 64ste). */
export const FLAM_Q = 1 / 16;
/** Een roll: minstens drie slagen even ver uit elkaar, hooguit een 32ste. */
export const ROLL_Q = 1 / 8;

export interface DrumHit {
  id: string;
  pitch: number;
  start: number;
  length: number;
  vel: number;
}

export interface Gesture {
  ghost?: boolean;
  /** Met een voorslag (flam). */
  flam?: boolean;
  /** Tremolostrepen: 1 achtsten, 2 zestienden, 3 32sten of sneller. */
  roll?: number;
}

/** Strepen voor een roll met slagen `d` kwartnoten uit elkaar. */
export const rollStrokes = (d: number) => (d >= 0.5 - 1e-9 ? 1 : d >= 0.25 - 1e-9 ? 2 : 3);

/**
 * De noten zoals de notatie ze toont: de voorslag van een flam en de extra slagen van een roll vallen weg, de eerste slag
 * van een roll duurt tot na de laatste. Per noot-id wat erbij hoort.
 */
export function drumGestures(notes: DrumHit[]): { notes: DrumHit[]; marks: Map<string, Gesture> } {
  const marks = new Map<string, Gesture>();
  const hidden = new Set<string>();
  const out = new Map<string, DrumHit>();
  const byPitch = new Map<number, DrumHit[]>();
  for (const n of notes) byPitch.set(n.pitch, [...(byPitch.get(n.pitch) ?? []), n]);
  const mark = (id: string, g: Gesture) => marks.set(id, { ...marks.get(id), ...g });
  for (const list of byPitch.values()) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (hidden.has(a.id)) continue;
      // Roll: drie of meer slagen met dezelfde afstand van hooguit een 32ste.
      // Elke slag van een roll is hooguit zo lang als de afstand: een gewone noot erna (op dezelfde afstand) hoort er niet bij.
      const d = list[i + 1] ? list[i + 1].start - a.start : 0;
      let j = i;
      if (a.length <= d + 1e-6)
        while (d > 1e-9 && d <= ROLL_Q + 1e-9 && list[j + 1] && Math.abs(list[j + 1].start - list[j].start - d) < 1e-6 && list[j + 1].length <= d + 1e-6) j++;
      if (j - i >= 2) {
        for (let k = i + 1; k <= j; k++) hidden.add(list[k].id);
        out.set(a.id, { ...a, length: list[j].start + d - a.start });
        mark(a.id, { roll: rollStrokes(d) });
        i = j;
        continue;
      }
      // Flam: een zachtere slag vlak voor een slag op dezelfde klank.
      const b = list[i + 1];
      if (b && b.start - a.start > 1e-9 && b.start - a.start <= FLAM_Q + 1e-9 && a.vel < b.vel) {
        hidden.add(a.id);
        mark(b.id, { flam: true });
        continue;
      }
    }
  }
  for (const n of notes) {
    if (hidden.has(n.id)) continue;
    const m = out.get(n.id) ?? n;
    if (n.vel <= GHOST_VEL) mark(n.id, { ghost: true });
    out.set(n.id, m);
  }
  return { notes: notes.filter((n) => !hidden.has(n.id)).map((n) => out.get(n.id)!), marks };
}

/** Een flam maken of weghalen: de voorslag is een slag op dezelfde klank een 64ste eerder met ruim de helft van de aanslag. */
export function flamHit(main: DrumHit, id: string): DrumHit {
  return { id, pitch: main.pitch, start: main.start - FLAM_Q, length: FLAM_Q, vel: Math.max(1, Math.round(main.vel * 0.55)) };
}

/** Een roll van 32sten over de lengte van een noot (de eerste slag is de noot zelf). */
export function rollHits(main: DrumHit, newId: () => string): DrumHit[] {
  const n = Math.max(3, Math.round(main.length / ROLL_Q));
  return Array.from({ length: n }, (_, k) => ({ ...main, id: k ? newId() : main.id, start: main.start + k * ROLL_Q, length: ROLL_Q }));
}

/**
 * Een drumpatroon als noten voor de notatie: elke stap op zijn plek in het raster van zestienden (zonder swing; swing is
 * spelen, geen notatie) en zo lang als tot de volgende slag in dezelfde stem (handen of voeten), hooguit tot de volgende
 * tel. De aanslag uit het patroon (zonder het volume van de pad), zodat een zachte stap een ghost note wordt.
 */
export function patternScoreNotes(kit: DrumKit, clips: DrumClip[], map: TimeMap): DrumHit[] {
  const hits: Omit<DrumHit, "length">[] = [];
  let seq = 0;
  for (const c of clips) {
    const p = kit.patterns.find((x) => x.id === c.patternId);
    if (!p) continue;
    const len = patternBars(p) * 4;
    const qs = map.qAt(c.start);
    const qe = map.qAt(c.start + c.bars);
    const base = qs - clipPhase(c, patternBars(p)) * 4;
    for (let rep = 0; base + rep * len < qe - 1e-9; rep++) {
      for (const [padId, row] of Object.entries(p.hits)) {
        const pad = kit.pads.find((x) => x.id === padId);
        if (!pad || pad.mute) continue;
        for (let step = 0; step < p.steps; step++) {
          const v = row[step] ?? 0;
          const q = base + rep * len + step / 4;
          if (v <= 0 || q < qs - 1e-9 || q >= qe - 1e-9) continue;
          hits.push({ id: `p${seq++}`, pitch: padNote(pad), start: Math.round(q * 1e6) / 1e6, vel: Math.max(1, Math.min(127, Math.round(v * 127))) });
        }
      }
    }
  }
  const voiceOf = (pitch: number) => drumPlace(pitch).voice;
  return hits
    .map((h) => {
      const next = Math.min(...hits.filter((o) => voiceOf(o.pitch) === voiceOf(h.pitch) && o.start > h.start + 1e-9).map((o) => o.start), Infinity);
      const beatEnd = Math.floor(h.start + 1e-9) + 1;
      return { ...h, length: Math.max(0.25, Math.min(next, beatEnd) - h.start) };
    })
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
