// Generators en transforms in de piano roll (zoals de generators en transforms van Ableton 12): noten maken met een
// paar knoppen (Rhythm, Seed, Stacks) en gekozen noten omvormen (Connect, Recombine). Zuivere functies op een lijst
// noten, tijden in tellen vanaf het begin van de inhoud van het blok; toeval komt uit een vaste seed, dus dezelfde
// knoppen geven altijd hetzelfde. Nagerekend in scripts/verify-notegen.ts.

import { noteId, type Note } from "./midi";
import { snapPitch, stepInKey } from "./keySnap";
import { scalePitchClasses, type Key } from "./theory";

const EPS = 1e-9;
type KeyAt = (beat: number) => Key;
const sorted = (notes: Note[]) => [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
const clampPitch = (p: number) => Math.max(0, Math.min(127, Math.round(p)));

export type GenType = "rhythm" | "seed" | "stacks";
export const GEN_TYPES: GenType[] = ["rhythm", "seed", "stacks"];

export interface GenParamDef {
  key: string;
  min: number;
  max: number;
  def: number;
  step?: number;
  /** Knoppen in plaats van een schuif: de waarde is `min` plus de plek in de lijst. */
  choices?: string[];
  /** Een toonhoogte: toon de naam. */
  pitch?: boolean;
  unit?: string;
}

/** Stapgroottes in tellen voor de knoppen 1/4, 1/8, 1/16, 1/32. */
export const GEN_STEPS = [1, 0.5, 0.25, 0.125];
export const GEN_STEP_NAMES = ["1/4", "1/8", "1/16", "1/32"];
/** Akkoordreeksen als trappen (1 is de grondtoon van de toonsoort). */
export const PROGRESSIONS: number[][] = [[1, 5, 6, 4], [6, 4, 1, 5], [1, 6, 4, 5], [2, 5, 1, 1], [1, 4, 5, 4], [1, 4, 6, 5]];
const ROMAN = ["I", "ii", "iii", "IV", "V", "vi", "vii°"];
export const PROGRESSION_NAMES = PROGRESSIONS.map((p) => p.map((d) => ROMAN[d - 1]).join(" "));
/** Hoe lang een akkoord duurt, in tellen. */
export const CHORD_LENS = [2, 4, 8];

export const GEN_PARAMS: Record<GenType, GenParamDef[]> = {
  rhythm: [
    { key: "pitch", min: 0, max: 127, def: 60, pitch: true },
    { key: "step", min: 0, max: 3, def: 2, choices: GEN_STEP_NAMES },
    { key: "steps", min: 2, max: 32, def: 16 },
    { key: "pulses", min: 1, max: 32, def: 5 },
    { key: "rotate", min: 0, max: 31, def: 0 },
    { key: "gate", min: 10, max: 100, def: 80, unit: "%" },
    { key: "vel", min: 1, max: 127, def: 100 },
    { key: "accent", min: 0, max: 60, def: 20 },
  ],
  seed: [
    { key: "low", min: 0, max: 120, def: 60, pitch: true },
    { key: "range", min: 1, max: 36, def: 12 },
    { key: "step", min: 0, max: 3, def: 2, choices: GEN_STEP_NAMES },
    { key: "density", min: 5, max: 100, def: 60, unit: "%" },
    { key: "inKey", min: 0, max: 1, def: 1, choices: ["Off", "On"] },
    { key: "vel", min: 1, max: 127, def: 100 },
    { key: "seed", min: 1, max: 999, def: 1 },
  ],
  stacks: [
    { key: "prog", min: 0, max: PROGRESSIONS.length - 1, def: 0, choices: PROGRESSION_NAMES },
    { key: "len", min: 0, max: CHORD_LENS.length - 1, def: 1, choices: ["1/2", "1", "2"] },
    { key: "kind", min: 0, max: 1, def: 0, choices: ["3", "7"] },
    { key: "root", min: 24, max: 84, def: 48, pitch: true },
    { key: "inv", min: 0, max: 1, def: 1, choices: ["Off", "On"] },
    { key: "vel", min: 1, max: 127, def: 90 },
  ],
};

export type GenParams = Record<string, number>;

export function genDefaults(t: GenType): GenParams {
  return Object.fromEntries(GEN_PARAMS[t].map((d) => [d.key, d.def]));
}

/** Een waarde binnen zijn grenzen (onbekend of geen getal: de standaard). */
export function genParam(t: GenType, p: GenParams | undefined, key: string): number {
  const d = GEN_PARAMS[t].find((x) => x.key === key);
  if (!d) return 0;
  const v = p?.[key];
  if (typeof v !== "number" || !Number.isFinite(v)) return d.def;
  return Math.max(d.min, Math.min(d.max, Math.round(v / (d.step ?? 1)) * (d.step ?? 1)));
}

/** Een vast toevalsgetal tussen 0 en 1 (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Een euclidisch ritme: `pulses` slagen zo gelijk mogelijk over `steps` stappen (Bjorklund, als de formule van
 * Bresenham), de eerste slag op stap 0; `rotate` schuift het patroon naar rechts.
 */
export function euclid(steps: number, pulses: number, rotate = 0): boolean[] {
  const n = Math.max(1, Math.round(steps));
  const k = Math.max(0, Math.min(n, Math.round(pulses)));
  const base = Array.from({ length: n }, (_, i) => Math.floor((i * k) / n) !== Math.floor(((i - 1) * k) / n) || (i === 0 && k > 0));
  const r = ((Math.round(rotate) % n) + n) % n;
  return base.map((_, i) => base[(i - r + n) % n]);
}

/** Rhythm: een euclidisch patroon op één toon over [from, to). De eerste slag van elke ronde krijgt een accent. */
export function genRhythm(from: number, to: number, p: GenParams, newId: () => string = noteId): Note[] {
  const g = (k: string) => genParam("rhythm", p, k);
  const step = GEN_STEPS[g("step")];
  const steps = g("steps");
  const pattern = euclid(steps, Math.min(g("pulses"), steps), g("rotate"));
  const first = pattern.indexOf(true);
  const out: Note[] = [];
  for (let i = 0, t = from; t < to - EPS; i++, t = from + i * step) {
    const k = i % steps;
    if (!pattern[k]) continue;
    const vel = Math.max(1, Math.min(127, g("vel") + (k === first ? 0 : -g("accent"))));
    out.push({ id: newId(), pitch: g("pitch"), start: t, length: Math.min(step * (g("gate") / 100), to - t), vel });
  }
  return out;
}

/** Seed: willekeurige noten (vaste seed) tussen `low` en `low + range`, op de toonsoort als `inKey` aan staat. */
export function genSeed(from: number, to: number, p: GenParams, keyAt: KeyAt, newId: () => string = noteId): Note[] {
  const g = (k: string) => genParam("seed", p, k);
  const step = GEN_STEPS[g("step")];
  const rand = rng(g("seed") * 7919);
  const out: Note[] = [];
  for (let i = 0, t = from; t < to - EPS; i++, t = from + i * step) {
    const hit = rand() < g("density") / 100;
    const r = rand();
    const v = rand();
    if (!hit) continue;
    let pitch = clampPitch(g("low") + Math.floor(r * (g("range") + 1)));
    if (g("inKey")) {
      pitch = snapPitch(pitch, keyAt(t), 1);
      if (pitch > g("low") + g("range")) pitch = snapPitch(pitch - 1, keyAt(t), -1);
    }
    out.push({ id: newId(), pitch, start: t, length: Math.min(step, to - t), vel: Math.max(1, Math.min(127, Math.round(g("vel") - 20 + v * 40))) });
  }
  return out;
}

/** De grondtoon van trap `degree` (1 tot 7) van de toonsoort, de eerste op of boven `low`. */
export function degreeRoot(degree: number, key: Key, low: number): number {
  const pcs = scalePitchClasses(key);
  const pc = pcs[(((degree - 1) % 7) + 7) % 7];
  let p = low;
  while (((p % 12) + 12) % 12 !== pc) p++;
  return clampPitch(p);
}

/**
 * Stacks: een akkoordreeks uit de toonsoort (drieklank of septiem op elke trap), elk akkoord `len` lang. Met `inv`
 * de omkering die het dichtst bij het vorige akkoord ligt (stemvoering), anders grondligging.
 */
export function genStacks(from: number, to: number, p: GenParams, keyAt: KeyAt, newId: () => string = noteId): Note[] {
  const g = (k: string) => genParam("stacks", p, k);
  const prog = PROGRESSIONS[g("prog")];
  const len = CHORD_LENS[g("len")];
  const out: Note[] = [];
  let prev: number[] | null = null;
  for (let i = 0, t = from; t < to - EPS; i++, t = from + i * len) {
    const key = keyAt(t);
    const root = degreeRoot(prog[i % prog.length], key, g("root"));
    let chord = (g("kind") ? [0, 2, 4, 6] : [0, 2, 4]).map((s) => stepInKey(root, s, key));
    if (g("inv") && prev) {
      // Alle omkeringen (de onderste toon een octaaf omhoog) en een octaaf lager; de kleinste beweging wint.
      const center = prev.reduce((a, b) => a + b, 0) / prev.length;
      let best = chord;
      let bestD = Infinity;
      let cur = chord.map((x) => x - 12);
      for (let k = 0; k < chord.length * 3; k++) {
        const c = cur.reduce((a, b) => a + b, 0) / cur.length;
        const d = Math.abs(c - center);
        if (d < bestD - EPS && cur.every((x) => x >= 0 && x <= 127)) {
          best = cur;
          bestD = d;
        }
        cur = [...cur.slice(1), cur[0] + 12];
      }
      chord = best;
    }
    prev = chord;
    for (const pitch of chord) out.push({ id: newId(), pitch, start: t, length: Math.min(len, to - t), vel: g("vel") });
  }
  return out;
}

/** Een generator draaien over [from, to). */
export function generate(t: GenType, from: number, to: number, p: GenParams, keyAt: KeyAt, newId: () => string = noteId): Note[] {
  if (!(to > from)) return [];
  if (t === "rhythm") return genRhythm(from, to, p, newId);
  if (t === "seed") return genSeed(from, to, p, keyAt, newId);
  return genStacks(from, to, p, keyAt, newId);
}

/**
 * Wat er na het genereren in het blok staat: met `replace` gaan de noten die in [from, to) beginnen weg (bij Rhythm
 * alleen die van dezelfde toon, zodat je drumpartijen per klank opbouwt), anders komt het erbij.
 */
export function applyGenerated(notes: Note[], made: Note[], from: number, to: number, replace: boolean, onlyPitch?: number): Note[] {
  const gone = (n: Note) => replace && n.start >= from - EPS && n.start < to - EPS && (onlyPitch === undefined || n.pitch === onlyPitch);
  return sorted([...notes.filter((n) => !gone(n)), ...made]);
}

// ---------------------------------------------------------------- transforms

/**
 * Connect: de gaten tussen opeenvolgende gekozen noten vullen met laddertonen die van de ene naar de volgende lopen,
 * in stappen van `step` tellen (een melodie wordt een loopje). Per begin telt de hoogste noot (de melodie).
 */
export function connectNotes(notes: Note[], ids: ReadonlySet<string>, step: number, keyAt: KeyAt, newId: () => string = noteId): { notes: Note[]; ids: string[] } {
  if (!(step > 0)) return { notes, ids: [...ids] };
  const top = new Map<number, Note>();
  for (const n of notes) {
    if (!ids.has(n.id)) continue;
    const k = Math.round(n.start * 1e6);
    if (!top.has(k) || top.get(k)!.pitch < n.pitch) top.set(k, n);
  }
  const line = [...top.values()].sort((a, b) => a.start - b.start);
  const made: Note[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const gapFrom = a.start + a.length;
    const slots = Math.floor((b.start - gapFrom) / step + EPS);
    if (slots < 1) continue;
    const key = keyAt(gapFrom);
    const dir = Math.sign(b.pitch - a.pitch);
    let p = a.pitch;
    for (let s = 0; s < slots; s++) {
      if (dir === 0) {
        // Dezelfde toon: een wisselnoot (een laddertoon erboven en terug).
        p = s % 2 ? a.pitch : stepInKey(a.pitch, 1, key);
      } else {
        // Een laddertoon verder richting de volgende noot, nooit tot op of voorbij die noot.
        const next = stepInKey(p, dir, key);
        if (dir > 0 ? next < b.pitch : next > b.pitch) p = next;
      }
      made.push({ id: newId(), pitch: p, start: gapFrom + s * step, length: step, vel: Math.max(1, Math.round(((a.vel + b.vel) / 2) * 0.85)) });
    }
  }
  return { notes: sorted([...notes, ...made]), ids: [...ids, ...made.map((n) => n.id)] };
}

export type RecombineMode = "rotate" | "reverse" | "shuffle";

/**
 * Recombine: het ritme blijft, de toonhoogtes van de gekozen noten wisselen van plek (één verder, omgekeerd of door
 * elkaar met een vaste seed). Aanslag en lengte blijven bij hun plek.
 */
export function recombineNotes(notes: Note[], ids: ReadonlySet<string>, mode: RecombineMode, seed = 1): Note[] {
  const chosen = sorted(notes.filter((n) => ids.has(n.id)));
  if (chosen.length < 2) return notes;
  let pitches = chosen.map((n) => n.pitch);
  if (mode === "rotate") pitches = [...pitches.slice(1), pitches[0]];
  else if (mode === "reverse") pitches = [...pitches].reverse();
  else {
    const r = rng(seed);
    for (let i = pitches.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [pitches[i], pitches[j]] = [pitches[j], pitches[i]];
    }
  }
  const to = new Map(chosen.map((n, i) => [n.id, pitches[i]]));
  return sorted(notes.map((n) => (to.has(n.id) ? { ...n, pitch: to.get(n.id)! } : n)));
}
