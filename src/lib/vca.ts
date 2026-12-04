// VCA-faders (docs/vca.md, stap 2 van de lijst na docs/gaten.md): een VCA is een spoor (`kind` "vca") zonder geluid
// waarvan de fader het volume van zijn leden stuurt. De leden wijzen ernaar met `TrackSpec.vca`; een spoor kan tegelijk
// in een groep of map zitten. Geen bus: het geluid gaat er niet doorheen.
//
// Hoe het klinkt: `withVcas` vouwt de VCA in zijn leden vóór motor en export (via `withModulators`), dus beide rekenen
// hetzelfde en de motor kent niets nieuws. Het volume van een lid wordt zijn eigen volume (fader of lijn) plus dat van
// de VCA (fader of lijn), in dB. Twee lijnen zijn recht in dB tussen hun punten, dus hun som ook: een punt op elke plek
// waar een van beide een punt heeft is exact. Demp en solo van de VCA gaan via `withFolders` naar de leden.
// Zonder React, zodat scripts/verify-vca.ts het narekent.

import { AUTO_MIN_DB, isActive, type AutoPoint } from "./automation";
import { FADER_MAX_DB } from "./mixer";
import type { SongData, TrackSpec } from "./song";

type T = Pick<TrackSpec, "id" | "kind" | "vca">;

export const isVca = (t: Pick<TrackSpec, "kind"> | undefined | null) => t?.kind === "vca";

/**
 * De VCA's boven een spoor, van dichtbij naar ver: zijn VCA, de VCA van die VCA, enzovoort (een VCA in een VCA). Een
 * verdwenen VCA of een kring houdt de rij op.
 */
export function vcaChain(tracks: readonly T[], t: T | undefined): string[] {
  const out: string[] = [];
  let cur = t;
  while (cur?.vca && cur.vca !== cur.id) {
    const next = tracks.find((x) => x.id === cur!.vca && isVca(x));
    if (!next || next.id === t!.id || out.includes(next.id)) break;
    out.push(next.id);
    cur = next;
  }
  return out;
}

/** De VCA van een spoor (ook van een VCA in een VCA), of null (geen, of hij bestaat niet meer). */
export function vcaOf(tracks: readonly T[], t: T | undefined): string | null {
  return vcaChain(tracks, t)[0] ?? null;
}

/** Of spoor `child` in VCA `parent` mag: `parent` is een VCA, niet het spoor zelf, en er ontstaat geen kring. */
export function canVcaInto(tracks: readonly T[], child: string, parent: string): boolean {
  if (child === parent || !tracks.some((x) => x.id === parent && isVca(x))) return false;
  const c = tracks.find((x) => x.id === child);
  return !isVca(c) || !vcaChain(tracks, tracks.find((x) => x.id === parent)).includes(child);
}

/** De waarde van een lijn net voor (`side` -1) of op en na (`side` 1) maat `at`. Vlak voor het eerste en na het laatste punt. */
export function laneAt(points: readonly AutoPoint[], at: number, side: -1 | 1): number {
  if (!points.length) return 0;
  if (at < points[0].at || (side < 0 && at === points[0].at)) return points[0].v;
  const last = points[points.length - 1];
  if (at > last.at || (side > 0 && at === last.at)) return last.v;
  // Op een plek met meer punten (een sprong): ervoor de eerste, erna de laatste.
  const same = points.filter((p) => p.at === at);
  if (same.length) return side < 0 ? same[0].v : same[same.length - 1].v;
  let i = 0;
  while (points[i + 1].at < at) i++;
  const a = points[i];
  const b = points[i + 1];
  return a.v + ((b.v - a.v) * (at - a.at)) / (b.at - a.at);
}

const clampDb = (v: number) => Math.max(AUTO_MIN_DB, Math.min(FADER_MAX_DB, v));

/**
 * De som van twee volumes in dB: `a` en `b` zijn een lijn (punten op volgorde) of een vaste waarde. Een punt op elke plek
 * van een van beide (twee bij een sprong), plus waar de som de grenzen van de fader kruist, zodat begrenzen per punt
 * hetzelfde is als per monster. Zonder lijnen null (dan telt alleen het getal).
 */
export function sumLanes(a: readonly AutoPoint[] | number, b: readonly AutoPoint[] | number, clamp = true): AutoPoint[] | null {
  const la = typeof a === "number" ? null : a;
  const lb = typeof b === "number" ? null : b;
  if (!la?.length && !lb?.length) return null;
  const at = (l: readonly AutoPoint[] | null, c: number, x: number, side: -1 | 1) => (l?.length ? laneAt(l, x, side) : c);
  const ca = typeof a === "number" ? a : 0;
  const cb = typeof b === "number" ? b : 0;
  const xs = [...new Set([...(la ?? []), ...(lb ?? [])].map((p) => p.at))].sort((x, y) => x - y);
  const raw: AutoPoint[] = [];
  for (const x of xs) {
    const before = at(la, ca, x, -1) + at(lb, cb, x, -1);
    const after = at(la, ca, x, 1) + at(lb, cb, x, 1);
    raw.push({ at: x, v: before });
    if (after !== before) raw.push({ at: x, v: after });
  }
  // Een tussenstap (VCA's boven elkaar) blijft onbegrensd; alleen de som die klinkt wordt begrensd.
  if (!clamp) return raw;
  // Kruist de som een grens tussen twee punten, dan een punt op de kruising.
  const out: AutoPoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    const q = raw[i - 1];
    if (q && q.at < p.at) {
      const cross = [AUTO_MIN_DB, FADER_MAX_DB]
        .filter((edge) => (q.v - edge) * (p.v - edge) < 0)
        .map((edge) => ({ at: q.at + ((edge - q.v) * (p.at - q.at)) / (p.v - q.v), v: edge }));
      out.push(...cross.sort((x, y) => x.at - y.at));
    }
    out.push(p);
  }
  return out.map((p) => ({ at: p.at, v: clampDb(p.v) }));
}

type Level = readonly AutoPoint[] | number;
type V = Pick<TrackSpec, "id" | "kind" | "vca" | "volumeDb" | "automation">;
const levelOf = (t: V): Level => (isActive(t.automation?.volume) ? t.automation!.volume! : (t.volumeDb ?? 0));
const addLevels = (a: Level, b: Level): Level => (typeof a === "number" && typeof b === "number" ? a + b : sumLanes(a, b, false)!);

/**
 * Wat de VCA's boven een spoor samen bij zijn volume optellen: een getal in dB, of een lijn als een van hen een lijn heeft.
 * Onbegrensd (de som die klinkt wordt pas begrensd). Zonder VCA 0.
 */
export function vcaOffset(tracks: readonly V[], t: V | undefined): Level {
  let acc: Level = 0;
  for (const id of vcaChain(tracks, t)) acc = addLevels(acc, levelOf(tracks.find((x) => x.id === id)!));
  return acc;
}

/** Wat de fader van een spoor in een VCA toont: zijn eigen volume plus dat van de VCA's erboven, als lijn. Zonder VCA null. */
export function vcaShown(tracks: readonly V[], t: V | undefined): AutoPoint[] | null {
  if (!t || !vcaChain(tracks, t).length) return null;
  const off = vcaOffset(tracks, t);
  const own = levelOf(t);
  return sumLanes(own, off) ?? [{ at: 0, v: clampDb((own as number) + (off as number)) }];
}

/**
 * Het project zoals het klinkt met de VCA's erin gevouwen: elk lid krijgt het volume (en de lijn) van zijn VCA's erbij,
 * ook van een VCA in een VCA. Zonder VCA's hetzelfde object terug.
 */
export function withVcas(song: SongData): SongData {
  const tracks = song.tracks ?? [];
  if (!tracks.some((t) => isVca(t))) return song;
  return {
    ...song,
    tracks: tracks.map((t) => {
      if (isVca(t) || !vcaChain(tracks, t).length) return t;
      const off = vcaOffset(tracks, t);
      const db = (t.volumeDb ?? 0) + vcaChain(tracks, t).reduce((sum, id) => sum + (tracks.find((x) => x.id === id)!.volumeDb ?? 0), 0);
      const lane = sumLanes(levelOf(t), off);
      return { ...t, volumeDb: db, ...(lane ? { automation: { ...(t.automation ?? {}), volume: lane } } : {}) };
    }),
  };
}
