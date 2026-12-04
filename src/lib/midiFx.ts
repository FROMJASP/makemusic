// MIDI-effecten vóór het instrument (stap 6b van docs/pianoroll.md): arpeggiator, akkoord, toonladder, velocity,
// echo en randomizer, als keten per spoor (`TrackSpec.midiFx`). Ze rekenen op de noten van elk blok, voordat de
// noten naar de motor, de export, de kit of een freeze gaan (`playedClips`), dus alles klinkt hetzelfde en
// vastzetten (`bakeMidiFx`) geeft precies wat je hoorde. Deterministisch: de randomizer leidt zijn toeval af van
// de noot zelf, niet van een klok. Zonder React; nagerekend in scripts/verify-midifx.ts.

import { audibleNotes, clipWindow, type MidiClip, type Note } from "./midi";
import { keyAtBeat, keySegments, snapPitch } from "./keySnap";
import { arpOrder, stampChords, type ArpPattern } from "./noteTools";
import { scalePitchClasses, type Key } from "./theory";
import type { TimeMap } from "./tempoMap";

const EPS = 1e-9;

export type MidiFxType = "arp" | "chord" | "scale" | "velocity" | "echo" | "random";
export const MIDI_FX_TYPES: MidiFxType[] = ["arp", "chord", "scale", "velocity", "echo", "random"];

export interface MidiFx {
  id: string;
  type: MidiFxType;
  /** Uitgezet: blijft in de keten, doet niets. */
  off?: boolean;
  /** Getallen per soort (`MIDI_FX_PARAMS`); wat ontbreekt is de standaard. */
  p: Record<string, number>;
}

/** Een parameter: grenzen, standaard, en voor keuzes de namen (de waarde is dan de index). */
export interface MidiFxParam {
  key: string;
  min: number;
  max: number;
  def: number;
  step?: number;
  /** Keuzes (de waarde is de index), anders een getal. */
  choices?: string[];
  /** Eenheid achter het getal. */
  unit?: string;
}

/** Arpeggio-snelheden in tellen (kwartnoten). */
export const ARP_RATES = [1, 0.5, 1 / 3, 0.25, 1 / 6, 0.125];
export const ARP_RATE_NAMES = ["1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32"];
const ARP_PATTERNS: (ArpPattern | "random")[] = ["up", "down", "updown", "random"];
/** Akkoordvormen: de eerste twee uit de toonsoort, de rest vaste halve tonen boven de noot. */
export const CHORD_SHAPES: { name: string; key?: "triad" | "seventh"; add?: number[] }[] = [
  { name: "Key triad", key: "triad" },
  { name: "Key 7th", key: "seventh" },
  { name: "Major", add: [4, 7] },
  { name: "Minor", add: [3, 7] },
  { name: "5", add: [7, 12] },
  { name: "Octave", add: [12] },
  { name: "Sus4", add: [5, 7] },
];

export const MIDI_FX_PARAMS: Record<MidiFxType, MidiFxParam[]> = {
  arp: [
    { key: "rate", min: 0, max: ARP_RATES.length - 1, def: 3, choices: ARP_RATE_NAMES },
    { key: "pattern", min: 0, max: 3, def: 0, choices: ["↑", "↓", "↕", "?"] },
    { key: "octaves", min: 1, max: 4, def: 1 },
    { key: "gate", min: 5, max: 100, def: 80, unit: "%" },
  ],
  chord: [{ key: "shape", min: 0, max: CHORD_SHAPES.length - 1, def: 0, choices: CHORD_SHAPES.map((c) => c.name) }],
  scale: [{ key: "dir", min: 0, max: 1, def: 0, choices: ["↓", "↑"] }],
  velocity: [
    { key: "scale", min: 0, max: 200, def: 100, step: 5, unit: "%" },
    { key: "offset", min: -64, max: 64, def: 0 },
    { key: "random", min: 0, max: 64, def: 0 },
  ],
  echo: [
    { key: "time", min: 0, max: ARP_RATES.length - 1, def: 1, choices: ARP_RATE_NAMES },
    { key: "repeats", min: 1, max: 8, def: 3 },
    { key: "decay", min: 5, max: 100, def: 60, step: 5, unit: "%" },
    { key: "pitch", min: -12, max: 12, def: 0, unit: "st" },
  ],
  random: [
    { key: "chance", min: 0, max: 100, def: 50, step: 5, unit: "%" },
    { key: "range", min: 1, max: 24, def: 2, unit: "st" },
    { key: "inKey", min: 0, max: 1, def: 1, choices: ["Free", "Key"] },
  ],
};

/** Een parameter met zijn standaard en binnen zijn grenzen. */
export function param(fx: MidiFx, key: string): number {
  const d = MIDI_FX_PARAMS[fx.type].find((x) => x.key === key);
  if (!d) return 0;
  const v = fx.p[key];
  return typeof v === "number" && Number.isFinite(v) ? Math.max(d.min, Math.min(d.max, Math.round(v))) : d.def;
}

/** Een nieuw effect met de standaarden. */
export function newMidiFx(type: MidiFxType, id: string): MidiFx {
  return { id, type, p: Object.fromEntries(MIDI_FX_PARAMS[type].map((x) => [x.key, x.def])) };
}

/** Een getal tussen 0 en 1 uit een tekst (FNV-1a): zelfde noot, zelfde toeval. */
export function chance01(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}

const clampVel = (v: number) => Math.max(1, Math.min(127, Math.round(v)));
const sorted = (notes: Note[]) => [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
/** Zelfde toon op dezelfde plek: één (de luidste). */
function dedupe(notes: Note[]): Note[] {
  const seen = new Map<string, Note>();
  for (const n of notes) {
    const k = `${n.pitch}@${Math.round(n.start * 1e6)}`;
    const o = seen.get(k);
    if (!o || n.vel > o.vel) seen.set(k, o ? { ...n, length: Math.max(n.length, o.length) } : n);
  }
  return sorted([...seen.values()]);
}

/**
 * Arpeggiator: op elke tik van het raster (vanaf tel 0 van het blok) klinkt de volgende toon van wat er op dat moment
 * vastgehouden wordt, in het patroon en over `octaves` octaven. Een tik zonder vastgehouden noten zet het patroon terug
 * naar het begin. Noten krijgen `gate` van een tik en de aanslag van hun toon.
 */
function arp(notes: Note[], fx: MidiFx): Note[] {
  if (!notes.length) return [];
  const rate = ARP_RATES[param(fx, "rate")];
  const pattern = ARP_PATTERNS[param(fx, "pattern")];
  const octaves = param(fx, "octaves");
  const gate = param(fx, "gate") / 100;
  const end = Math.max(...notes.map((n) => n.start + n.length));
  const out: Note[] = [];
  let i = 0;
  for (let k = Math.max(0, Math.floor(Math.min(...notes.map((n) => n.start)) / rate - EPS)); k * rate < end - EPS; k++) {
    const t = k * rate;
    const held = notes.filter((n) => n.start <= t + EPS && n.start + n.length > t + EPS);
    if (!held.length) {
      i = 0;
      continue;
    }
    const base = [...new Map(held.map((n) => [n.pitch, n])).values()].sort((a, b) => a.pitch - b.pitch);
    const tones: { pitch: number; vel: number }[] = [];
    for (let o = 0; o < octaves; o++) for (const n of base) if (n.pitch + 12 * o <= 127) tones.push({ pitch: n.pitch + 12 * o, vel: n.vel });
    const order = pattern === "random" ? tones : arpOrder(tones, pattern);
    const tone = pattern === "random" ? order[Math.floor(chance01(`${fx.id}|${k}`) * order.length)] : order[i % order.length];
    out.push({ id: `${fx.id}.${k}`, pitch: tone.pitch, start: t, length: rate * gate, vel: tone.vel });
    i++;
  }
  return out;
}

/** Akkoord: tonen erbij boven elke noot (uit de toonsoort of vaste halve tonen). */
function chord(notes: Note[], fx: MidiFx, keyAt: (beat: number) => Key): Note[] {
  const shape = CHORD_SHAPES[param(fx, "shape")];
  if (shape.key) {
    let k = 0;
    return dedupe(stampChords(notes, new Set(notes.map((n) => n.id)), shape.key, keyAt, () => `${fx.id}.${k++}`).notes);
  }
  const out = [...notes];
  for (const n of notes) for (const [j, d] of (shape.add ?? []).entries()) if (n.pitch + d <= 127) out.push({ ...n, id: `${n.id}.${fx.id}.${j}`, pitch: n.pitch + d });
  return dedupe(out);
}

/** Toonladder: elke noot naar de toonsoort op zijn plek (omlaag of omhoog). */
function scale(notes: Note[], fx: MidiFx, keyAt: (beat: number) => Key): Note[] {
  const dir = param(fx, "dir") ? 1 : -1;
  return dedupe(notes.map((n) => ({ ...n, pitch: snapPitch(n.pitch, keyAt(n.start), dir) })));
}

/** Velocity: schalen, verschuiven en wat toeval, altijd tussen 1 en 127. */
function velocity(notes: Note[], fx: MidiFx): Note[] {
  const sc = param(fx, "scale") / 100;
  const off = param(fx, "offset");
  const rnd = param(fx, "random");
  return notes.map((n) => {
    const r = rnd ? (chance01(`${fx.id}|${n.pitch}|${n.start}`) * 2 - 1) * rnd : 0;
    return { ...n, vel: clampVel(n.vel * sc + off + r) };
  });
}

/** Echo: herhalingen `time` later, elke keer zachter (`decay`) en eventueel hoger of lager. */
function echo(notes: Note[], fx: MidiFx): Note[] {
  const time = ARP_RATES[param(fx, "time")];
  const repeats = param(fx, "repeats");
  const decay = param(fx, "decay") / 100;
  const shift = param(fx, "pitch");
  const out = [...notes];
  for (const n of notes) {
    for (let k = 1; k <= repeats; k++) {
      const vel = Math.round(n.vel * decay ** k);
      const pitch = n.pitch + shift * k;
      if (vel < 1 || pitch < 0 || pitch > 127) break;
      out.push({ ...n, id: `${n.id}.${fx.id}.${k}`, start: n.start + time * k, pitch, vel });
    }
  }
  return dedupe(out);
}

/** Randomizer: met kans `chance` een toon tot `range` halve tonen hoger of lager, eventueel op de toonsoort. */
function random(notes: Note[], fx: MidiFx, keyAt: (beat: number) => Key): Note[] {
  const ch = param(fx, "chance") / 100;
  const range = param(fx, "range");
  const inKey = param(fx, "inKey") === 1;
  return dedupe(
    notes.map((n) => {
      const seed = `${fx.id}|${n.pitch}|${n.start}`;
      if (chance01(seed) >= ch) return n;
      const d = Math.round((chance01(`${seed}|d`) * 2 - 1) * range);
      let p = Math.max(0, Math.min(127, n.pitch + d));
      if (inKey) p = snapPitch(p, keyAt(n.start), d >= 0 ? 1 : -1);
      return { ...n, pitch: p };
    }),
  );
}

/** De keten op noten (tellen in het blok); `keyAt` geeft de toonsoort bij een tel. */
export function runMidiFx(notes: Note[], chain: MidiFx[] | undefined, keyAt: (beat: number) => Key): Note[] {
  let out = sorted(notes);
  for (const fx of chain ?? []) {
    if (fx.off) continue;
    if (fx.type === "arp") out = arp(out, fx);
    else if (fx.type === "chord") out = chord(out, fx, keyAt);
    else if (fx.type === "scale") out = scale(out, fx, keyAt);
    else if (fx.type === "velocity") out = velocity(out, fx);
    else if (fx.type === "echo") out = echo(out, fx);
    else out = random(out, fx, keyAt);
  }
  return out;
}

/**
 * De keten zoals de motor hem live gebruikt (engine/src/midifx.rs, `SpecJson`): per effect vier getallen, al
 * omgerekend (tijden in tellen, procenten als breuk), de toonsoort als twaalf bits (bit 0 = C) en het tempo.
 * Zonder werkzame effecten null: dan gaan de noten rechtstreeks naar het instrument.
 */
export function liveFxSpec(chain: MidiFx[] | undefined, key: Key, bpm: number): { bpm: number; scale: number; stages: { kind: MidiFxType; p: number[] }[] } | null {
  const on = (chain ?? []).filter((f) => !f.off).slice(0, 8);
  if (!on.length) return null;
  const scale = scalePitchClasses(key).reduce((m, pc) => m | (1 << pc), 0);
  const p = (f: MidiFx, k: string) => param(f, k);
  const stages = on.map((f) => {
    switch (f.type) {
      case "arp":
        return { kind: f.type, p: [ARP_RATES[p(f, "rate")], p(f, "pattern"), p(f, "octaves"), p(f, "gate") / 100] };
      case "chord":
        return { kind: f.type, p: [p(f, "shape")] };
      case "scale":
        return { kind: f.type, p: [p(f, "dir") ? 1 : -1] };
      case "velocity":
        return { kind: f.type, p: [p(f, "scale") / 100, p(f, "offset"), p(f, "random")] };
      case "echo":
        return { kind: f.type, p: [ARP_RATES[p(f, "time")], p(f, "repeats"), p(f, "decay") / 100, p(f, "pitch")] };
      default:
        return { kind: f.type, p: [p(f, "chance") / 100, p(f, "range"), p(f, "inKey")] };
    }
  });
  return { bpm, scale, stages };
}

/** Of een keten iets doet. */
export const hasMidiFx = (chain: MidiFx[] | undefined) => !!chain?.some((f) => !f.off);

type FxSong = { key: Key; sections: { key?: Key | null; bars: unknown[] }[]; midiClips?: Record<string, MidiClip[]> };

/**
 * De MIDI-blokken van een spoor zoals het instrument ze hoort: zonder keten de blokken zelf, anders per blok de
 * klinkende noten door de keten (venster en demp zijn dan verwerkt, dus geen offset). Wat de keten na het eind van
 * het blok laat klinken (de echostaart, de laatste arp-noot) klinkt uit: het blok krijgt `tail`. Een eigen noot die
 * over het eind loopt is al ingekort voor de keten hem zag.
 */
export function playedClips(song: FxSong, tr: { id: string; midiFx?: MidiFx[] }, map: TimeMap): MidiClip[] | undefined {
  const clips = song.midiClips?.[tr.id];
  if (!clips || !hasMidiFx(tr.midiFx)) return clips;
  return clips.map((c) => {
    const segs = keySegments(song, c, map);
    const off = (c.offset ?? 0) * 4;
    const notes = runMidiFx(audibleNotes(c, map) as Note[], tr.midiFx, (b) => keyAtBeat(segs, b + off));
    const out: MidiClip = { id: c.id, start: c.start, bars: c.bars, notes };
    if (c.cc) out.cc = shiftCc(c.cc, off);
    const len = clipWindow(out, map)[1];
    const tail = Math.max(0, ...notes.map((n) => n.start + n.length - len));
    if (tail > EPS) out.tail = tail;
    return out;
  });
}

/** Controllers in tellen van het blok zonder offset: alles `off` tellen eerder, wat ervoor lag valt weg. */
function shiftCc(cc: NonNullable<MidiClip["cc"]>, off: number): MidiClip["cc"] {
  if (!off) return cc;
  return Object.fromEntries(Object.entries(cc).map(([k, pts]) => [k, (pts ?? []).filter((pt) => pt.at >= off - EPS).map((pt) => ({ ...pt, at: pt.at - off }))])) as MidiClip["cc"];
}

/** Vastzetten: de blokken met wat de keten ervan maakt als gewone noten (nieuwe id's per noot, controllers mee). */
export function bakeMidiFx(song: FxSong, tr: { id: string; midiFx?: MidiFx[] }, map: TimeMap, newId: () => string): MidiClip[] {
  return (playedClips(song, tr, map) ?? []).map(({ tail, ...c }) => {
    // Een echostaart wordt deel van het blok: het blok groeit tot de maat waarin hij ophoudt.
    const bars = tail ? Math.max(c.bars, Math.ceil(map.barOfQ(map.qAt(c.start) + clipWindow(c, map)[1] + tail) - c.start - EPS)) : c.bars;
    return { ...c, bars, notes: c.notes.map((n) => ({ ...n, id: newId() })) };
  });
}
