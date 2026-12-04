// Gereedschap op de gekozen noten (stap 6a van docs/pianoroll.md): strum, arpeggio, flam, een akkoord stempelen
// op de toonsoort en een blok splitsen per toonhoogte (drums uit één blok naar losse sporen). Zuivere functies op een
// lijst noten, tijden in tellen; nagerekend in scripts/verify-notetools.ts.

import { noteId, type MidiClip, type Note } from "./midi";
import { stepInKey } from "./keySnap";
import type { Key } from "./theory";

const EPS = 1e-9;
type Ids = ReadonlySet<string>;
const sorted = (notes: Note[]) => [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);

/** De gekozen noten in groepjes die tegelijk beginnen (een akkoord), op volgorde van begin. */
function chordsOf(notes: Note[], ids: Ids): Note[][] {
  const groups: Note[][] = [];
  for (const n of sorted(notes.filter((x) => ids.has(x.id)))) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g[0].start - n.start) < EPS) g.push(n);
    else groups.push([n]);
  }
  return groups;
}

/**
 * Strum (zoals een gitaar): binnen elk akkoord begint elke volgende noot `spread` tellen later, van laag naar hoog
 * (`up`) of van hoog naar laag (`down`). Het eind blijft staan; een noot wordt nooit korter dan `spread`.
 */
export function strumNotes(notes: Note[], ids: Ids, spread: number, dir: "up" | "down"): Note[] {
  const moved = new Map<string, Note>();
  for (const g of chordsOf(notes, ids)) {
    if (g.length < 2) continue;
    const order = [...g].sort((a, b) => (dir === "up" ? a.pitch - b.pitch : b.pitch - a.pitch));
    order.forEach((n, k) => {
      if (k === 0) return;
      const start = n.start + k * spread;
      moved.set(n.id, { ...n, start, length: Math.max(spread, n.start + n.length - start) });
    });
  }
  return sorted(notes.map((n) => moved.get(n.id) ?? n));
}

export type ArpPattern = "up" | "down" | "updown";

/** De volgorde van de tonen van een akkoord (laag naar hoog gegeven) in een patroon; op-neer zonder de randen dubbel. */
export function arpOrder<T>(low2high: T[], pattern: ArpPattern): T[] {
  if (pattern === "up") return [...low2high];
  if (pattern === "down") return [...low2high].reverse();
  return low2high.length < 3 ? [...low2high] : [...low2high, ...low2high.slice(1, -1).reverse()];
}

/**
 * Arpeggio: elk akkoord (twee of meer noten die tegelijk beginnen) wordt een loopje van noten van `step` tellen
 * over de duur van het akkoord (tot de langste noot), in het patroon. Een losse noot blijft staan. Geeft de noten
 * en de id's van wat er nu gekozen is.
 */
export function arpeggiate(notes: Note[], ids: Ids, step: number, pattern: ArpPattern, newId: () => string = noteId): { notes: Note[]; ids: string[] } {
  if (!(step > 0)) return { notes, ids: [...ids] };
  const gone = new Set<string>();
  const made: Note[] = [];
  const keep: string[] = [];
  for (const g of chordsOf(notes, ids)) {
    if (g.length < 2) {
      keep.push(g[0].id);
      continue;
    }
    const order = arpOrder([...g].sort((a, b) => a.pitch - b.pitch), pattern);
    const start = g[0].start;
    const end = Math.max(...g.map((n) => n.start + n.length));
    for (let t = start, i = 0; t < end - EPS; t += step, i++) {
      const src = order[i % order.length];
      made.push({ ...src, id: newId(), start: t, length: Math.min(step, end - t) });
    }
    for (const n of g) gone.add(n.id);
  }
  return { notes: sorted([...notes.filter((n) => !gone.has(n.id)), ...made]), ids: [...keep, ...made.map((n) => n.id)] };
}

/**
 * Flam: een voorslag van dezelfde toon `gap` tellen voor elke gekozen noot, zachter (60% van de aanslag). Geen
 * voorslag als hij voor het begin van het blok zou vallen. Geeft de noten en de id's van de gekozen plus de voorslagen.
 */
export function flamNotes(notes: Note[], ids: Ids, gap: number, newId: () => string = noteId): { notes: Note[]; ids: string[] } {
  const made: Note[] = [];
  for (const n of notes) {
    if (!ids.has(n.id) || n.start - gap < -EPS) continue;
    made.push({ id: newId(), pitch: n.pitch, start: Math.max(0, n.start - gap), length: gap, vel: Math.max(1, Math.round(n.vel * 0.6)) });
  }
  return { notes: sorted([...notes, ...made]), ids: [...ids, ...made.map((n) => n.id)] };
}

export type StampKind = "triad" | "seventh" | "power";

/**
 * Een akkoord stempelen op elke gekozen noot (Chord stamp in FL Studio): de noot is de grondtoon, de rest komt uit
 * de toonsoort op die plek (drieklank: terts en kwint, septiem: ook de septiem). `power` is kwint en octaaf,
 * los van de toonsoort. Een toon die er al op dezelfde plek staat komt er niet dubbel bij.
 */
export function stampChords(notes: Note[], ids: Ids, kind: StampKind, keyAt: (beat: number) => Key, newId: () => string = noteId): { notes: Note[]; ids: string[] } {
  const made: Note[] = [];
  const has = (p: number, at: number) => [...notes, ...made].some((x) => x.pitch === p && Math.abs(x.start - at) < EPS);
  for (const n of notes) {
    if (!ids.has(n.id)) continue;
    const key = keyAt(n.start);
    const up = kind === "power" ? [n.pitch + 7, n.pitch + 12] : (kind === "seventh" ? [2, 4, 6] : [2, 4]).map((s) => stepInKey(n.pitch, s, key));
    for (const p of up) {
      if (p > 127 || has(p, n.start)) continue;
      made.push({ ...n, id: newId(), pitch: p });
    }
  }
  return { notes: sorted([...notes, ...made]), ids: [...ids, ...made.map((n) => n.id)] };
}

/**
 * Een blok splitsen per toonhoogte (Logic: Separate by note pitch): per toon een blok met dezelfde plek en lengte en
 * alleen die noten, van laag naar hoog. Controllers en lusrondes gaan niet mee (die horen bij het hele blok).
 */
export function splitByPitch(c: MidiClip, newClipId: () => string, newId: () => string = noteId): { pitch: number; clip: MidiClip }[] {
  const pitches = [...new Set(c.notes.map((n) => n.pitch))].sort((a, b) => a - b);
  return pitches.map((pitch) => {
    const clip: MidiClip = { id: newClipId(), start: c.start, bars: c.bars, notes: c.notes.filter((n) => n.pitch === pitch).map((n) => ({ ...n, id: newId() })) };
    if (c.offset) clip.offset = c.offset;
    return { pitch, clip };
  });
}
