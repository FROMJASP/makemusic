// De MIDI-koppelingen van deze computer, in sets zoals de sneltoetsen (Hotkeys.tsx): iedereen
// die hier werkt kiest zijn eigen set. Een koppeling weet de naam van zijn ingang, dus een
// controller die je loskoppelt en weer aansluit krijgt dezelfde koppelingen terug. Een set
// bewaart ook de bedieningspanelen (Mackie Control, HUI), welke ingangen alleen bedienen, en
// wat er naar buiten gaat (MIDI-klok, MTC). Opslag: localStorage `ohmydaw-midimap`.

import type { MidiBinding, MidiSource, ParamTarget } from "./midiLearn";
import type { Protocol } from "./surface";

export interface SurfaceCfg {
  input: string;
  output: string;
  protocol: Protocol;
}

export interface MidiOut {
  clock: string[];
  mtc: string[];
  /** 0: 24, 1: 25, 2: 29,97 drop, 3: 30 beelden per seconde. */
  mtcKind: number;
}

export type MidiTemplateId = "empty" | "selected" | "gm16";

export interface MidiSet {
  id: string;
  name: string;
  template: MidiTemplateId;
  bindings: MidiBinding[];
  surfaces: SurfaceCfg[];
  /** Ingangen die alleen bedienen: hun noten spelen geen instrument. */
  controlPorts: string[];
  out: MidiOut;
  /** MIDI-klok van buiten volgen (tempo, start en stop). */
  follow?: string | null;
}

interface Stored {
  active: string;
  sets: MidiSet[];
}

/** Een koppeling met poort "*" geldt voor elke ingang (templates). */
export const ANY_PORT = "*";

const sel = (key: ParamTarget["key"]): ParamTarget => ({ scope: "sel", key });
const cc = (ch: number, n: number): MidiSource => ({ kind: "cc", ch, cc: n });

/** De templates: leeg, het geselecteerde spoor op CC 7 en 10, of het GM-mengpaneel (kanaal n is spoor n). */
export const MIDI_TEMPLATES: Record<MidiTemplateId, { name: string; bindings: () => MidiBinding[] }> = {
  empty: { name: "Empty", bindings: () => [] },
  selected: {
    name: "Selected track (CC 7, CC 10)",
    bindings: () => [
      { id: "t-vol", port: ANY_PORT, src: cc(0, 7), mode: "abs", target: { type: "param", param: sel("volume") } },
      { id: "t-pan", port: ANY_PORT, src: cc(0, 10), mode: "abs", target: { type: "param", param: sel("pan") } },
    ],
  },
  gm16: {
    name: "GM mixer (channel = track)",
    bindings: () =>
      Array.from({ length: 16 }, (_, ch) => [
        { id: `g-vol-${ch}`, port: ANY_PORT, src: cc(ch, 7), mode: "abs" as const, target: { type: "param" as const, param: { scope: "pos" as const, pos: ch, key: "volume" as const } } },
        { id: `g-pan-${ch}`, port: ANY_PORT, src: cc(ch, 10), mode: "abs" as const, target: { type: "param" as const, param: { scope: "pos" as const, pos: ch, key: "pan" as const } } },
      ]).flat(),
  },
};

const KEY = "ohmydaw-midimap";
const emptyOut = (): MidiOut => ({ clock: [], mtc: [], mtcKind: 1 });

export function newSet(name: string, template: MidiTemplateId, id = rid()): MidiSet {
  return { id, name, template, bindings: MIDI_TEMPLATES[template].bindings(), surfaces: [], controlPorts: [], out: emptyOut(), follow: null };
}

const rid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));
const fresh = (): Stored => ({ active: "default", sets: [newSet("OhMyDAW", "empty", "default")] });

let cache: Stored | null = null;
const listeners = new Set<() => void>();

function clean(x: Partial<MidiSet>): MidiSet {
  return {
    id: x.id ?? rid(),
    name: x.name ?? "MIDI",
    template: x.template ?? "empty",
    bindings: Array.isArray(x.bindings) ? x.bindings : [],
    surfaces: Array.isArray(x.surfaces) ? x.surfaces : [],
    controlPorts: Array.isArray(x.controlPorts) ? x.controlPorts : [],
    out: { ...emptyOut(), ...(x.out ?? {}) },
    follow: x.follow ?? null,
  };
}

export function readMidiMap(): Stored {
  if (cache) return cache;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    const p = raw ? (JSON.parse(raw) as Stored) : null;
    cache = p?.sets?.length ? { active: p.active, sets: p.sets.map(clean) } : fresh();
  } catch {
    cache = fresh();
  }
  return cache;
}

function write(next: Stored) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Geen opslag: dan geldt het voor nu.
  }
  listeners.forEach((l) => l());
}

export const subscribeMidiMap = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const activeSet = (st = readMidiMap()) => st.sets.find((x) => x.id === st.active) ?? st.sets[0];

/** De actieve set aanpassen. */
export function editSet(fn: (s: MidiSet) => MidiSet) {
  const st = readMidiMap();
  const a = activeSet(st);
  write({ ...st, sets: st.sets.map((x) => (x.id === a.id ? fn(x) : x)) });
}

export const midiSets = {
  setActive: (id: string) => write({ ...readMidiMap(), active: id }),
  create: (name: string, template: MidiTemplateId) => {
    const st = readMidiMap();
    const s = newSet(name, template);
    write({ active: s.id, sets: [...st.sets, s] });
  },
  rename: (id: string, name: string) => {
    const st = readMidiMap();
    write({ ...st, sets: st.sets.map((x) => (x.id === id ? { ...x, name } : x)) });
  },
  remove: (id: string) => {
    const st = readMidiMap();
    const sets = st.sets.filter((x) => x.id !== id);
    write(sets.length ? { active: st.active === id ? sets[0].id : st.active, sets } : fresh());
  },
  /** Terug naar het template (koppelingen weg, panelen en uitgangen blijven). */
  reset: (id: string) => {
    const st = readMidiMap();
    write({ ...st, sets: st.sets.map((x) => (x.id === id ? { ...x, bindings: MIDI_TEMPLATES[x.template].bindings() } : x)) });
  },
};

/** Een koppeling erbij; een andere koppeling met dezelfde bron gaat weg (één bron, één doel). */
export function addBinding(b: MidiBinding) {
  editSet((s) => ({
    ...s,
    bindings: [...s.bindings.filter((x) => !(x.port === b.port && JSON.stringify(x.src) === JSON.stringify(b.src))), b],
  }));
}
export const updateBinding = (id: string, patch: Partial<MidiBinding>) =>
  editSet((s) => ({ ...s, bindings: s.bindings.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
export const removeBinding = (id: string) => editSet((s) => ({ ...s, bindings: s.bindings.filter((x) => x.id !== id) }));

/** Alleen voor tests: de opslag vergeten. */
export function resetMidiMapCache() {
  cache = null;
}
