// Noten bewerken in de piano roll (docs/pianoroll.md, stap 1): kopiëren, plakken,
// dupliceren, knippen, samenvoegen, legato, vaste lengte, overlap weghalen, dempen,
// uitrekken, omkeren en spiegelen. Zuivere functies op een lijst noten, zonder
// scherm; nagerekend in scripts/verify-noteedit.ts. Tijden in tellen.

import { noteId, type Note } from "./midi";

const EPS = 1e-9;
type Ids = ReadonlySet<string>;

const pick = (notes: Note[], ids: Ids) => notes.filter((n) => ids.has(n.id));
const sorted = (notes: Note[]) => [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
const clampPitch = (p: number) => Math.max(0, Math.min(127, p));

/** Alle noten van één toonhoogte (klik op een toets van het klavier). */
export const notesOfPitch = (notes: Note[], pitch: number): string[] => notes.filter((n) => n.pitch === pitch).map((n) => n.id);

/** Begin van de eerste en eind van de laatste noot. */
export function spanOf(notes: Note[]): [number, number] {
  if (!notes.length) return [0, 0];
  return [Math.min(...notes.map((n) => n.start)), Math.max(...notes.map((n) => n.start + n.length))];
}

/** Het klembord: de noten met hun begin vanaf de eerste, en de lengte van het geheel. */
export interface NoteClip {
  notes: Omit<Note, "id">[];
  span: number;
}

export function copyNotes(notes: Note[], ids: Ids): NoteClip | null {
  const chosen = pick(notes, ids);
  if (!chosen.length) return null;
  const [a, b] = spanOf(chosen);
  return { span: b - a, notes: sorted(chosen).map((n) => ({ pitch: n.pitch, start: n.start - a, length: n.length, vel: n.vel, ...(n.mute ? { mute: true } : {}) })) };
}

/** Het klembord op tel `at` neerleggen. Geeft de nieuwe lijst en de id's van wat erbij kwam. */
export function pasteNotes(notes: Note[], clip: NoteClip, at: number, newId: () => string = noteId): { notes: Note[]; ids: string[] } {
  const fresh = clip.notes.map((n) => ({ ...n, id: newId(), start: Math.max(0, at + n.start) }));
  return { notes: sorted([...notes, ...fresh]), ids: fresh.map((n) => n.id) };
}

/**
 * Dupliceren (Mod+D): de selectie nog eens direct erachter. De verschuiving is de lengte van de
 * selectie, naar boven afgerond op het raster (`step`), zodat een patroon op zijn tel blijft.
 */
export function duplicateNotes(notes: Note[], ids: Ids, step: number, newId: () => string = noteId) {
  const c = copyNotes(notes, ids);
  if (!c) return { notes, ids: [] as string[] };
  const [a] = spanOf(pick(notes, ids));
  const shift = step > 0 ? Math.max(step, Math.ceil(c.span / step - EPS) * step) : c.span;
  return pasteNotes(notes, c, a + shift, newId);
}

/** Gekozen noten die over tel `at` lopen in tweeën knippen. */
export function splitNotesAt(notes: Note[], ids: Ids, at: number, newId: () => string = noteId): Note[] {
  const out: Note[] = [];
  for (const n of notes) {
    if (!ids.has(n.id) || at <= n.start + EPS || at >= n.start + n.length - EPS) {
      out.push(n);
      continue;
    }
    out.push({ ...n, length: at - n.start }, { ...n, id: newId(), start: at, length: n.start + n.length - at });
  }
  return sorted(out);
}

/** Gekozen noten in stukjes van één rasterstap hakken (zoals Chop in Ableton). */
export function chopNotes(notes: Note[], ids: Ids, step: number, newId: () => string = noteId): Note[] {
  if (!(step > 0)) return notes;
  const out: Note[] = [];
  for (const n of notes) {
    if (!ids.has(n.id)) {
      out.push(n);
      continue;
    }
    // Knippen op de rasterlijnen binnen de noot.
    const cuts: number[] = [];
    for (let t = Math.floor(n.start / step + 1 - EPS) * step; t < n.start + n.length - EPS; t += step) if (t > n.start + EPS) cuts.push(t);
    let from = n.start;
    let first = true;
    for (const t of [...cuts, n.start + n.length]) {
      out.push({ ...n, id: first ? n.id : newId(), start: from, length: t - from });
      first = false;
      from = t;
    }
  }
  return sorted(out);
}

/**
 * Samenvoegen (Mod+J): gekozen noten van dezelfde toonhoogte die elkaar raken of overlappen worden
 * één noot, van het eerste begin tot het laatste eind, met de aanslag van de eerste.
 */
export function joinNotes(notes: Note[], ids: Ids): Note[] {
  const rest = notes.filter((n) => !ids.has(n.id));
  const byPitch = new Map<number, Note[]>();
  for (const n of sorted(pick(notes, ids))) byPitch.set(n.pitch, [...(byPitch.get(n.pitch) ?? []), n]);
  const joined: Note[] = [];
  for (const list of byPitch.values()) {
    let cur = { ...list[0] };
    for (const n of list.slice(1)) {
      if (n.start <= cur.start + cur.length + EPS) cur = { ...cur, length: Math.max(cur.start + cur.length, n.start + n.length) - cur.start };
      else {
        joined.push(cur);
        cur = { ...n };
      }
    }
    joined.push(cur);
  }
  return sorted([...rest, ...joined]);
}

/**
 * Legato: elke gekozen noot loopt door tot het begin van de volgende gekozen noot die later begint
 * (een akkoord telt als één moment). De laatste blijft zoals hij is.
 */
export function legatoNotes(notes: Note[], ids: Ids): Note[] {
  const starts = [...new Set(pick(notes, ids).map((n) => n.start))].sort((a, b) => a - b);
  return notes.map((n) => {
    if (!ids.has(n.id)) return n;
    const next = starts.find((s) => s > n.start + EPS);
    return next === undefined ? n : { ...n, length: next - n.start };
  });
}

/** Alle gekozen noten even lang. */
export const fixedLength = (notes: Note[], ids: Ids, length: number): Note[] => notes.map((n) => (ids.has(n.id) ? { ...n, length } : n));

/** Overlap weghalen: een gekozen noot stopt waar de volgende noot van dezelfde toonhoogte begint. */
export function removeOverlaps(notes: Note[], ids: Ids): Note[] {
  return notes.map((n) => {
    if (!ids.has(n.id)) return n;
    const next = notes.filter((m) => m.pitch === n.pitch && m.id !== n.id && m.start > n.start + EPS).reduce((s, m) => Math.min(s, m.start), Infinity);
    return next < n.start + n.length - EPS ? { ...n, length: next - n.start } : n;
  });
}

/** Dempen aan of uit. Is één gekozen noot niet gedempt, dan worden ze allemaal gedempt. */
export function toggleMute(notes: Note[], ids: Ids): Note[] {
  const mute = pick(notes, ids).some((n) => !n.mute);
  return notes.map((n) => {
    if (!ids.has(n.id)) return n;
    if (mute) return { ...n, mute: true };
    const rest = { ...n };
    delete rest.mute;
    return rest;
  });
}

/** Uitrekken in de tijd vanaf het begin van de selectie (2 is twee keer zo lang, 0,5 half). */
export function stretchNotes(notes: Note[], ids: Ids, factor: number): Note[] {
  if (!(factor > 0)) return notes;
  const [a] = spanOf(pick(notes, ids));
  return notes.map((n) => (ids.has(n.id) ? { ...n, start: a + (n.start - a) * factor, length: n.length * factor } : n));
}

/** Achterstevoren: wat aan het eind van de selectie eindigde begint nu aan het begin. */
export function reverseNotes(notes: Note[], ids: Ids): Note[] {
  const [a, b] = spanOf(pick(notes, ids));
  return sorted(notes.map((n) => (ids.has(n.id) ? { ...n, start: a + b - (n.start + n.length) } : n)));
}

/** Spiegelen in toonhoogte: de hoogste wordt de laagste, om het midden van de selectie. */
export function invertNotes(notes: Note[], ids: Ids): Note[] {
  const ps = pick(notes, ids).map((n) => n.pitch);
  if (!ps.length) return notes;
  const sum = Math.min(...ps) + Math.max(...ps);
  return notes.map((n) => (ids.has(n.id) ? { ...n, pitch: clampPitch(sum - n.pitch) } : n));
}

/** Langer of korter met `d` tellen, nooit korter dan `min`. */
export const lengthBy = (notes: Note[], ids: Ids, d: number, min: number): Note[] =>
  notes.map((n) => (ids.has(n.id) ? { ...n, length: Math.max(min, n.length + d) } : n));

/** Aanslag zetten (een getal) voor alle gekozen noten, 1 tot 127. */
export const setVelocity = (notes: Note[], ids: Ids, vel: number): Note[] =>
  notes.map((n) => (ids.has(n.id) ? { ...n, vel: Math.max(1, Math.min(127, Math.round(vel))) } : n));

/** Het begin verschuiven zonder het eind (de linkerrand slepen), nooit korter dan `min`. */
export const moveStartBy = (notes: Note[], ids: Ids, d: number, min: number): Note[] =>
  notes.map((n) => {
    if (!ids.has(n.id)) return n;
    const end = n.start + n.length;
    const start = Math.max(0, Math.min(end - min, n.start + d));
    return { ...n, start, length: end - start };
  });
