// Razor-gebieden zoals REAPER (stap 9b van docs/regions-ux.md): stukken tijd per spoor, los van de tijdselectie, met
// gaten ertussen en op sporen die niet naast elkaar liggen. Wissen, knippen op de randen, kopiëren, plakken en
// dupliceren gaan alleen over wat in de gebieden ligt. Geen React: na te rekenen in scripts/verify-razor.ts.
//
// Alles in maten, zoals regions en blokken. Wissen laat een gat (Slip); vergrendelde regions blijven heel.

import type { ClipBase } from "./drums";
import { clearClipsIn, clearRegionsIn, cropClip, cropRegion, placeClip } from "./rangeEdit";
import { place, regionEnd, type Region, type RegionTime } from "./regions";
import type { TimeMap } from "./tempoMap";
import { sorted, valueAt, type AutoPoint, type Automation } from "./automation";

export interface RazorArea {
  /** Het spoor, of `auto:<spoor>` voor de automation-baan van dat spoor. */
  track: string;
  from: number;
  to: number;
  /** Op een automation-baan: welke lijn (`volume`, `pan`, `fx:...`). */
  key?: string;
}

/** De automation-baan van spoor `t` als rij in de razor-volgorde. */
export const autoRow = (t: string) => `auto:${t}`;
/** Het spoor van een automation-rij, of null voor een gewone baan. */
export const autoTrack = (row: string) => (row.startsWith("auto:") ? row.slice(5) : null);

const EPS = 1e-9;

/** Gebieden opgeruimd: per spoor op volgorde, overlappende of rakende samen, lege weg. */
export function cleanAreas(areas: readonly RazorArea[]): RazorArea[] {
  const out: RazorArea[] = [];
  const id = (a: RazorArea) => `${a.track}|${a.key ?? ""}`;
  const sorted = areas.filter((a) => a.to - a.from > 1e-6).map((a) => ({ ...a })).sort((a, b) => (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : a.from - b.from));
  for (const a of sorted) {
    const last = out[out.length - 1];
    if (last && id(last) === id(a) && a.from <= last.to + EPS) last.to = Math.max(last.to, a.to);
    else out.push(a);
  }
  return out;
}

/** Een gebied over de sporen `tracks` (in schermvolgorde) erbij, of in plaats van de rest. `keyOf`: de lijn van een automation-rij. */
export function withArea(areas: readonly RazorArea[], tracks: readonly string[], from: number, to: number, add: boolean, keyOf: (row: string) => string | undefined = () => undefined): RazorArea[] {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  const fresh = tracks.map((track) => {
    const key = autoTrack(track) ? keyOf(track) : undefined;
    return key ? { track, from: a, to: b, key } : { track, from: a, to: b };
  });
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
  tracks?: { id: string; automation?: Automation }[];
}

// ---------------------------------------------------------------- automation-punten

/** Punten tussen `from` en `to` weg; de waarden op de randen blijven (er komt een punt), dus ervoor en erna klinkt gelijk. */
export function clearPoints(points: AutoPoint[], from: number, to: number): AutoPoint[] {
  if (!points.length) return points;
  const pts = sorted(points);
  const inner = pts.filter((p) => p.at > from + EPS && p.at < to - EPS);
  if (!inner.length) return pts;
  const keep = pts.filter((p) => !inner.includes(p));
  return sorted([...keep, { at: from, v: valueAt(pts, from) }, { at: to, v: valueAt(pts, to) }]).filter((p, i, l) => !(i && Math.abs(l[i - 1].at - p.at) < EPS && l[i - 1].v === p.v));
}
/** Het stuk lijn tussen `from` en `to`, vanaf 0: de randwaarden plus de punten ertussen. Leeg zonder lijn. */
export function cropPoints(points: AutoPoint[] | undefined, from: number, to: number): AutoPoint[] {
  if (!points?.length) return [];
  const pts = sorted(points);
  const inner = pts.filter((p) => p.at > from + EPS && p.at < to - EPS);
  return [{ at: 0, v: valueAt(pts, from) }, ...inner.map((p) => ({ at: p.at - from, v: p.v })), { at: to - from, v: valueAt(pts, to) }];
}
/** Een stuk lijn (`piece`, plekken vanaf `at`) neerleggen: wat daar lag gaat weg, ervoor en erna blijft gelijk. */
export function pastePoints(points: AutoPoint[] | undefined, piece: AutoPoint[], at: number): AutoPoint[] {
  if (!piece.length) return points ?? [];
  const a0 = piece[0].at;
  at += a0;
  piece = piece.map((p) => ({ ...p, at: p.at - a0 }));
  const len = piece[piece.length - 1].at;
  const base = sorted(points ?? []);
  const before = base.length ? valueAt(base, at) : piece[0].v;
  const after = base.length ? valueAt(base, at + len) : piece[piece.length - 1].v;
  const keep = base.filter((p) => p.at < at - EPS || p.at > at + len + EPS);
  const edges = base.length ? [{ at, v: before }] : [];
  const tail = base.length ? [{ at: at + len, v: after }] : [];
  return sorted([...keep.filter((p) => p.at < at), ...edges, ...piece.map((p) => ({ at: p.at + at, v: p.v })), ...tail, ...keep.filter((p) => p.at > at)]);
}
function autoOf(d: RazorSong, row: string, key: string): { list: AutoPoint[] | undefined; set(l: AutoPoint[]): void } | null {
  const t = autoTrack(row);
  const tr = t ? d.tracks?.find((x) => x.id === t) : null;
  if (!tr) return null;
  return { list: tr.automation?.[key], set: (l) => void (tr.automation = { ...(tr.automation ?? {}), [key]: l }) };
}

type Clips = "drumClips" | "midiClips";
const CLIPS: Clips[] = ["drumClips", "midiClips"];

/** Alles in de gebieden weg (wat erover hangt wordt bijgesneden of in tweeën geknipt). Bewerkt `d`. */
export function razorClear(d: RazorSong, areas: readonly RazorArea[], rt: RegionTime, map: TimeMap, newId: () => string): void {
  for (const a of cleanAreas(areas)) {
    if (a.key) {
      const au = autoOf(d, a.track, a.key);
      if (au?.list?.length) au.set(clearPoints(au.list, a.from, a.to));
      continue;
    }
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
  rows: { row: number; regions: Region[]; drumClips: ClipBase[]; midiClips: ClipBase[]; points?: AutoPoint[] }[];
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
    // Een automation-rij: het stuk lijn (alleen het eerste gebied telt; een rij heeft er zelden meer).
    const key = mine[0]?.key;
    if (key) {
      const au = autoOf(d, t, key);
      const a = mine[0];
      return { row: Math.max(0, order.indexOf(t) - top), regions: [], drumClips: [], midiClips: [], points: cropPoints(au?.list, a.from, a.to).map((p) => ({ ...p, at: p.at + a.from - start })) };
    }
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
export function razorPaste(d: RazorSong, clip: RazorClip, at: number, order: readonly string[], first: number, rt: RegionTime, map: TimeMap, newId: () => string, keyOf: (row: string) => string | undefined = () => undefined): RazorArea[] {
  const placed: RazorArea[] = [];
  for (const row of clip.rows) {
    const t = order[first + row.row];
    if (!t) continue;
    // Punten alleen op een automation-rij, stukken alleen op een spoor.
    if (autoTrack(t)) {
      const key = keyOf(t);
      const au = key ? autoOf(d, t, key) : null;
      if (au && row.points?.length) {
        au.set(pastePoints(au.list, row.points, at));
        placed.push({ track: t, from: at, to: at + clip.length, key });
      }
      continue;
    }
    if (row.points) continue;
    const shift = <X extends { start: number; id: string }>(x: X) => ({ ...x, id: newId(), start: x.start + at });
    if (row.regions.length) d.regions = { ...(d.regions ?? {}), [t]: row.regions.map(shift).reduce((l, r) => place(l, r, rt), d.regions?.[t] ?? []) };
    for (const k of CLIPS) if (row[k].length) d[k] = { ...(d[k] ?? {}), [t]: row[k].map(shift).reduce((l, c) => placeClip(l, c, map), d[k]?.[t] ?? []) };
    placed.push({ track: t, from: at, to: at + clip.length });
  }
  return cleanAreas(placed);
}

/** Dupliceren: wat in de gebieden ligt direct erachter nog eens; geeft de verschoven gebieden. Bewerkt `d`. */
export function razorDuplicate(d: RazorSong, areas: readonly RazorArea[], order: readonly string[], rt: RegionTime, map: TimeMap, newId: () => string, keyOf: (row: string) => string | undefined = () => undefined): RazorArea[] {
  const all = cleanAreas(areas);
  const clip = razorCopy(d, all, order, rt, map);
  if (!clip) return all;
  const start = Math.min(...all.map((a) => a.from));
  const top = Math.min(...all.map((a) => order.indexOf(a.track)));
  // Rijen tellen vanaf het bovenste spoor, dus elk stuk komt weer op zijn eigen spoor.
  razorPaste(d, clip, start + clip.length, order, top, rt, map, newId, keyOf);
  return all.map((a) => ({ ...a, from: a.from + clip.length, to: a.to + clip.length }));
}

/**
 * Verslepen (met de inhoud): wat in de gebieden ligt `dBars` maten verder en `dRows` rijen lager, het oude stuk leeg
 * (`copy`: blijft staan). Geeft de nieuwe gebieden. Bewerkt `d`.
 */
export function razorMove(d: RazorSong, areas: readonly RazorArea[], dBars: number, dRows: number, copy: boolean, order: readonly string[], rt: RegionTime, map: TimeMap, newId: () => string, keyOf: (row: string) => string | undefined = () => undefined): RazorArea[] {
  const all = cleanAreas(areas);
  const clip = razorCopy(d, all, order, rt, map);
  if (!clip || (!dBars && !dRows)) return all;
  const start = Math.min(...all.map((a) => a.from));
  const top = Math.min(...all.map((a) => order.indexOf(a.track)));
  if (!copy) razorClear(d, all, rt, map, newId);
  razorPaste(d, clip, Math.max(0, start + dBars), order, Math.max(0, top + dRows), rt, map, newId, keyOf);
  return cleanAreas(all.flatMap((a) => {
    const t = order[order.indexOf(a.track) + dRows];
    if (!t || !!autoTrack(t) !== !!autoTrack(a.track)) return [];
    const k = autoTrack(t) ? keyOf(t) : undefined;
    return [{ track: t, from: Math.max(0, a.from + dBars), to: Math.max(0, a.from + dBars) + (a.to - a.from), ...(k ? { key: k } : {}) }];
  }));
}
