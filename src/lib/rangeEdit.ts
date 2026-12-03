// Bewerken op een stuk tijd: dupliceren (Ctrl/Cmd+D) en wissen binnen een
// selectie, zoals in Pro Tools en Ableton. Geen browser, geen React: het
// rekenwerk staat in scripts/verify-theory.ts.
//
// Dupliceren met een tijdselectie kopieert wat er binnen de selectie ligt (stukken
// die er half in liggen worden bijgesneden) en legt het direct achter de selectie;
// de selectie schuift mee, zodat nog eens Ctrl+D het patroon verder herhaalt.
// Zonder tijdselectie gaan de geselecteerde regions en drumblokken als geheel mee,
// verschoven over de lengte van wat geselecteerd is (van het eerste begin tot het
// laatste eind), dus direct erachter.

import type { ClipBase } from "./drums";
import { barSec, bpmFor, place, regionEnd, type BpmOf, type Region } from "./regions";

const EPS = 1e-9;

/** Het deel van een region tussen `from` en `to` (in maten), of null als daar niets van ligt. */
export function cropRegion(r: Region, from: number, to: number, bpm: BpmOf, id = r.id): Region | null {
  const end = regionEnd(r, bpm);
  const a = Math.max(r.start, from);
  const b = Math.min(end, to);
  if (b - a <= 1e-6) return null;
  const s = barSec(bpmFor(bpm, r));
  const length = (b - a) * s;
  // Een fade blijft alleen staan als zijn rand er nog is.
  const fadeIn = a > r.start + EPS ? 0 : Math.min(r.fadeIn, length);
  const fadeOut = b < end - EPS ? 0 : Math.min(r.fadeOut, length - fadeIn);
  return { ...r, id, start: a, offset: r.offset + (a - r.start) * s, length, fadeIn, fadeOut };
}

/** Het deel van een drumblok tussen `from` en `to`; het patroon loopt door op zijn plek. */
export function cropClip<C extends ClipBase>(c: C, from: number, to: number, id = c.id): C | null {
  const a = Math.max(c.start, from);
  const b = Math.min(c.start + c.bars, to);
  if (b - a <= 1e-6) return null;
  return { ...c, id, start: a, bars: b - a, offset: (c.offset ?? 0) + (a - c.start) };
}

/** Een blok neerleggen: wat eronder lag wordt ingekort of verdwijnt, zoals bij regions. */
export function placeClip<C extends ClipBase>(list: C[], c: C): C[] {
  const a = c.start;
  const b = c.start + c.bars;
  const out: C[] = [];
  for (const x of list) {
    if (x.id === c.id) continue;
    const xa = x.start;
    const xb = x.start + x.bars;
    if (xb <= a + EPS || xa >= b - EPS) out.push(x);
    else {
      if (xa < a) out.push({ ...x, bars: a - xa });
      if (xb > b) out.push({ ...x, id: x.id + "-r", start: b, bars: xb - b, offset: (x.offset ?? 0) + (b - xa) });
    }
  }
  return [...out, c].sort((p, q) => p.start - q.start);
}

/** Wat er tussen `from` en `to` ligt, `shift` maten verderop neergelegd. Geeft ook de nieuwe id's. */
export function duplicateRegionsIn(list: Region[], from: number, to: number, shift: number, bpm: BpmOf, newId: () => string) {
  const copies = list
    .map((r) => cropRegion(r, from, to, bpm, newId()))
    .filter((r): r is Region => !!r)
    .map((r) => ({ ...r, start: r.start + shift }));
  return { list: copies.reduce((l, c) => place(l, c, bpm), list), ids: copies.map((c) => c.id) };
}

export function duplicateClipsIn<C extends ClipBase>(list: C[], from: number, to: number, shift: number, newId: () => string) {
  const copies = list
    .map((c) => cropClip(c, from, to, newId()))
    .filter((c): c is C => !!c)
    .map((c) => ({ ...c, start: c.start + shift }));
  return { list: copies.reduce((l, c) => placeClip(l, c), list), ids: copies.map((c) => c.id) };
}

/** Bepaalde regions (op id) `shift` maten verderop nog eens neerleggen; `newId` krijgt de id van het origineel. */
export function duplicateRegions(list: Region[], ids: readonly string[], shift: number, bpm: BpmOf, newId: (of: string) => string) {
  const copies = list.filter((r) => ids.includes(r.id)).map((r) => ({ ...r, id: newId(r.id), start: r.start + shift }));
  return { list: copies.reduce((l, c) => place(l, c, bpm), list), ids: copies.map((c) => c.id) };
}

export function duplicateClips<C extends ClipBase>(list: C[], ids: readonly string[], shift: number, newId: (of: string) => string) {
  const copies = list.filter((c) => ids.includes(c.id)).map((c) => ({ ...c, id: newId(c.id), start: c.start + shift }));
  return { list: copies.reduce((l, c) => placeClip(l, c), list), ids: copies.map((c) => c.id) };
}

/** Alles tussen `from` en `to` weg; wat erover hangt wordt bijgesneden of in tweeën geknipt. */
export function clearRegionsIn(list: Region[], from: number, to: number, bpm: BpmOf, newId: () => string): Region[] {
  const out: Region[] = [];
  for (const r of list) {
    const end = regionEnd(r, bpm);
    if (end <= from + EPS || r.start >= to - EPS) {
      out.push(r);
      continue;
    }
    const left = cropRegion(r, -Infinity, from, bpm);
    const right = cropRegion(r, to, Infinity, bpm, left ? newId() : r.id);
    if (left) out.push(left);
    if (right) out.push(right);
  }
  return out.sort((p, q) => p.start - q.start);
}

export function clearClipsIn<C extends ClipBase>(list: C[], from: number, to: number, newId: () => string): C[] {
  const out: C[] = [];
  for (const c of list) {
    if (c.start + c.bars <= from + EPS || c.start >= to - EPS) {
      out.push(c);
      continue;
    }
    const left = cropClip(c, -Infinity, from);
    const right = cropClip(c, to, Infinity, left ? newId() : c.id);
    if (left) out.push(left);
    if (right) out.push(right);
  }
  return out.sort((p, q) => p.start - q.start);
}

/** Of een stuk van `start` tot `end` in de selectie ligt (raken telt niet). */
export const overlaps = (start: number, end: number, from: number, to: number) => start < to - EPS && end > from + EPS;
