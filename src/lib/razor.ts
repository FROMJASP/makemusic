// Razor-gebieden zoals REAPER (stap 9b van docs/regions-ux.md): stukken tijd per spoor, los van de tijdselectie, met
// gaten ertussen en op sporen die niet naast elkaar liggen. Wissen, knippen op de randen, kopiëren, plakken en
// dupliceren gaan alleen over wat in de gebieden ligt. Geen React: na te rekenen in scripts/verify-razor.ts.
//
// Alles in maten, zoals regions en blokken. Wissen laat een gat (Slip); vergrendelde regions blijven heel.

import type { ClipBase } from "./drums";
import { clearClipsIn, clearRegionsIn, cropClip, cropRegion, placeClip } from "./rangeEdit";
import { place, regionEnd, type Region, type RegionTime } from "./regions";
import type { TimeMap } from "./tempoMap";

export interface RazorArea {
  track: string;
  from: number;
  to: number;
}

const EPS = 1e-9;

/** Gebieden opgeruimd: per spoor op volgorde, overlappende of rakende samen, lege weg. */
export function cleanAreas(areas: readonly RazorArea[]): RazorArea[] {
  const out: RazorArea[] = [];
  const sorted = areas.filter((a) => a.to - a.from > 1e-6).map((a) => ({ ...a })).sort((a, b) => (a.track < b.track ? -1 : a.track > b.track ? 1 : a.from - b.from));
  for (const a of sorted) {
    const last = out[out.length - 1];
    if (last && last.track === a.track && a.from <= last.to + EPS) last.to = Math.max(last.to, a.to);
    else out.push(a);
  }
  return out;
}

/** Een gebied over de sporen `tracks` (in schermvolgorde) erbij, of in plaats van de rest. */
export function withArea(areas: readonly RazorArea[], tracks: readonly string[], from: number, to: number, add: boolean): RazorArea[] {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  const fresh = tracks.map((track) => ({ track, from: a, to: b }));
  return cleanAreas(add ? [...areas, ...fresh] : fresh);
}

/** De sporen tussen twee sporen in schermvolgorde (beide erbij). */
export function tracksBetween(order: readonly string[], a: string, b: string): string[] {
  const i = order.indexOf(a);
  const j = order.indexOf(b);
  if (i < 0 || j < 0) return [a];
  return order.slice(Math.min(i, j), Math.max(i, j) + 1);
}

/** Waar een stuk in een gebied valt: de gebieden van één spoor. */
const areasOf = (areas: readonly RazorArea[], track: string) => areas.filter((a) => a.track === track);

/** De lijsten van een project die per spoor stukken hebben. */
export interface RazorSong {
  regions?: Record<string, Region[]>;
  drumClips?: Record<string, ClipBase[]>;
  midiClips?: Record<string, ClipBase[]>;
}

type Clips = "drumClips" | "midiClips";
const CLIPS: Clips[] = ["drumClips", "midiClips"];

/** Alles in de gebieden weg (wat erover hangt wordt bijgesneden of in tweeën geknipt). Bewerkt `d`. */
export function razorClear(d: RazorSong, areas: readonly RazorArea[], rt: RegionTime, map: TimeMap, newId: () => string): void {
  for (const a of cleanAreas(areas)) {
    if (d.regions?.[a.track]) d.regions[a.track] = clearRegionsIn(d.regions[a.track], a.from, a.to, rt, newId);
    for (const k of CLIPS) if (d[k]?.[a.track]) d[k]![a.track] = clearClipsIn(d[k]![a.track], a.from, a.to, map, newId);
  }
}

/** Een region in twee op `at` (niets als hij er niet overheen hangt of vergrendeld is). */
function cutRegions(list: Region[], at: number, rt: RegionTime, newId: () => string): Region[] {
  return list.flatMap((r) => {
    if (r.locked || at <= r.start + EPS || at >= regionEnd(r, rt) - EPS) return [r];
    return [cropRegion(r, -Infinity, at, rt), cropRegion(r, at, Infinity, rt, newId())].filter((x): x is Region => !!x);
  });
}
function cutClips<C extends ClipBase>(list: C[], at: number, map: TimeMap, newId: () => string): C[] {
  return list.flatMap((c) => {
    if (at <= c.start + EPS || at >= c.start + c.bars - EPS) return [c];
    return [cropClip(c, -Infinity, at, map), cropClip(c, at, Infinity, map, newId())].filter((x): x is C => !!x);
  });
}

/** Knippen op de randen van elk gebied. Bewerkt `d`. */
export function razorSplit(d: RazorSong, areas: readonly RazorArea[], rt: RegionTime, map: TimeMap, newId: () => string): void {
  for (const a of cleanAreas(areas)) {
    for (const at of [a.from, a.to]) {
      if (d.regions?.[a.track]) d.regions[a.track] = cutRegions(d.regions[a.track], at, rt, newId);
      for (const k of CLIPS) if (d[k]?.[a.track]) d[k]![a.track] = cutClips(d[k]![a.track], at, map, newId);
    }
  }
}

/** Wat gekopieerd is: per spoor (als rij vanaf het bovenste spoor) de stukken, met plekken vanaf het begin. */
export interface RazorClip {
  /** Lengte van het geheel, van het vroegste begin tot het laatste eind (maten). */
  length: number;
  rows: { row: number; regions: Region[]; drumClips: ClipBase[]; midiClips: ClipBase[] }[];
}

/** Kopiëren: wat in de gebieden ligt, bijgesneden. `order` is de schermvolgorde van de sporen. */
export function razorCopy(d: RazorSong, areas: readonly RazorArea[], order: readonly string[], rt: RegionTime, map: TimeMap): RazorClip | null {
  const all = cleanAreas(areas);
  if (!all.length) return null;
  const start = Math.min(...all.map((a) => a.from));
  const end = Math.max(...all.map((a) => a.to));
  const tracks = [...new Set(all.map((a) => a.track))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const top = order.indexOf(tracks[0]);
  const rows = tracks.map((t) => {
    const mine = areasOf(all, t);
    const crop = <X>(list: X[] | undefined, fn: (x: X, a: RazorArea) => X | null) => mine.flatMap((a) => (list ?? []).map((x) => fn(x, a)).filter((x): x is X => !!x));
    const back = <X extends { start: number }>(x: X) => ({ ...x, start: x.start - start });
    return {
      row: Math.max(0, order.indexOf(t) - top),
      regions: crop(d.regions?.[t], (r, a) => cropRegion(r, a.from, a.to, rt)).map(back),
      drumClips: crop(d.drumClips?.[t], (c, a) => cropClip(c, a.from, a.to, map)).map(back),
      midiClips: crop(d.midiClips?.[t], (c, a) => cropClip(c, a.from, a.to, map)).map(back),
    };
  });
  return { length: end - start, rows };
}

/**
 * Plakken op maat `at`, de bovenste rij op spoor `order[first]`; wat eronder lag wordt bijgesneden. Rijen voorbij het
 * laatste spoor vallen weg. Elk stuk een nieuwe id. Bewerkt `d`; geeft de gebieden waar het nu ligt.
 */
export function razorPaste(d: RazorSong, clip: RazorClip, at: number, order: readonly string[], first: number, rt: RegionTime, map: TimeMap, newId: () => string): RazorArea[] {
  const placed: RazorArea[] = [];
  for (const row of clip.rows) {
    const t = order[first + row.row];
    if (!t) continue;
    const shift = <X extends { start: number; id: string }>(x: X) => ({ ...x, id: newId(), start: x.start + at });
    if (row.regions.length) d.regions = { ...(d.regions ?? {}), [t]: row.regions.map(shift).reduce((l, r) => place(l, r, rt), d.regions?.[t] ?? []) };
    for (const k of CLIPS) if (row[k].length) d[k] = { ...(d[k] ?? {}), [t]: row[k].map(shift).reduce((l, c) => placeClip(l, c, map), d[k]?.[t] ?? []) };
    placed.push({ track: t, from: at, to: at + clip.length });
  }
  return cleanAreas(placed);
}

/** Dupliceren: wat in de gebieden ligt direct erachter nog eens; geeft de verschoven gebieden. Bewerkt `d`. */
export function razorDuplicate(d: RazorSong, areas: readonly RazorArea[], order: readonly string[], rt: RegionTime, map: TimeMap, newId: () => string): RazorArea[] {
  const all = cleanAreas(areas);
  const clip = razorCopy(d, all, order, rt, map);
  if (!clip) return all;
  const start = Math.min(...all.map((a) => a.from));
  const top = Math.min(...all.map((a) => order.indexOf(a.track)));
  // Rijen tellen vanaf het bovenste spoor, dus elk stuk komt weer op zijn eigen spoor.
  razorPaste(d, clip, start + clip.length, order, top, rt, map, newId);
  return all.map((a) => ({ ...a, from: a.from + clip.length, to: a.to + clip.length }));
}
