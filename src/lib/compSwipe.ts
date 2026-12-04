// Comping per stuk (docs/comping.md, stap 4 van de lijst na docs/gaten.md): zoals Quick Swipe Comping in Logic. Vegen
// over een takebaan legt dat stuk van de take in de comp, los van maatgrenzen (op het raster, of vrij), met een korte
// crossfade op elke naad met een andere take. Een stuk dat precies aansluit op hetzelfde stuk van dezelfde take wordt
// er één region mee. Zonder React, zodat scripts/verify-compswipe.ts het narekent.

import type { XfadeKind } from "./fadeShape";
import { crossfade, leftNeighbour, place, regionEnd, type Region, type RegionTime } from "./regions";

/** De crossfade op een naad, in seconden (Logic gebruikt standaard 10 ms bij comping). */
export const COMP_XFADE = 0.01;
const EPS = 1e-6;

/** Kan `b` zonder naad achter `a` (zelfde take, aansluitend in tijd en bestand, verder gelijk)? */
function joins(a: Region, b: Region, rt: RegionTime): boolean {
  if (a.takeId !== b.takeId || a.elastic || b.elastic || a.fx || b.fx || a.gainLine || b.gainLine) return false;
  if ((a.gainDb ?? 0) !== (b.gainDb ?? 0) || (a.pitch ?? 0) !== (b.pitch ?? 0) || !!a.mute !== !!b.mute) return false;
  if (rt.rate(a) !== rt.rate(b)) return false;
  return Math.abs(regionEnd(a, rt) - b.start) < EPS && Math.abs(a.offset + a.length - b.offset) < EPS;
}

/**
 * `r` in de comp `list` leggen: crossfades met hun naad binnen het nieuwe stuk gaan eerst terug naar een naad zonder
 * overlap (anders bleven er snippers van achter), wat eronder lag wordt bijgesneden (`place`), een aansluitend stuk van dezelfde take
 * smelt samen, en op een naad met een andere take komt een crossfade van `xfade` seconden (`crossfade`, de linker loopt
 * door, de rechter begint eerder). Een naad met een gat ertussen krijgt niets.
 */
export function compSwipe(
  list: Region[],
  r: Region,
  rt: RegionTime,
  sourceSeconds: (takeId: string) => number,
  xfade = COMP_XFADE,
  kind: XfadeKind = "power",
): Region[] {
  const a0 = r.start;
  const b0 = regionEnd(r, rt);
  let out = list;
  for (const x of [...list].sort((p, q) => p.start - q.start)) {
    const now = out.find((y) => y.id === x.id);
    if (!now) continue;
    const left = leftNeighbour(out, now, rt);
    if (!left) continue;
    const le = regionEnd(left, rt);
    if (le <= now.start + EPS) continue;
    const seam = (now.start + le) / 2;
    if (seam < a0 - EPS || seam > b0 + EPS) continue;
    out = crossfade(out, now.id, 0, rt, sourceSeconds);
  }
  out = place(out, r, rt);
  let cur = out.find((x) => x.id === r.id)!;
  const touchingLeft = () => out.find((x) => x.id !== cur.id && !x.locked && Math.abs(regionEnd(x, rt) - cur.start) < EPS);
  const touchingRight = () => out.find((x) => x.id !== cur.id && !x.locked && Math.abs(x.start - regionEnd(cur, rt)) < EPS);
  // Zelfde take, naadloos: één region.
  const L = touchingLeft();
  if (L && joins(L, cur, rt)) {
    const merged = { ...L, length: L.length + cur.length, fadeOut: cur.fadeOut, fadeOutShape: cur.fadeOutShape };
    if (!merged.fadeOutShape) delete merged.fadeOutShape;
    out = out.filter((x) => x.id !== cur.id).map((x) => (x.id === L.id ? merged : x));
    cur = merged;
  }
  const R = touchingRight();
  if (R && joins(cur, R, rt)) {
    const merged = { ...cur, length: cur.length + R.length, fadeOut: R.fadeOut, fadeOutShape: R.fadeOutShape };
    if (!merged.fadeOutShape) delete merged.fadeOutShape;
    out = out.filter((x) => x.id !== R.id).map((x) => (x.id === cur.id ? merged : x));
    cur = merged;
  }
  if (xfade <= 0) return out;
  // Naden met een andere take.
  const L2 = touchingLeft();
  if (L2) out = crossfade(out, cur.id, xfade, rt, sourceSeconds, kind);
  cur = out.find((x) => x.id === cur.id)!;
  const R2 = out.find((x) => x.id !== cur.id && !x.locked && x.start >= cur.start + EPS && Math.abs(x.start - regionEnd(cur, rt)) < EPS);
  if (R2) out = crossfade(out, R2.id, xfade, rt, sourceSeconds, kind);
  return out.sort((p, q) => p.start - q.start);
}

/**
 * Het stuk dat een klik (zonder vegen) kiest: de region van de comp onder `at`, anders de maat waar `at` in valt. In
 * maten, `[van, tot)`.
 */
export function clickSpan(comp: Region[], at: number, rt: RegionTime): [number, number] {
  const hit = comp.find((x) => x.start <= at + EPS && regionEnd(x, rt) > at + EPS);
  if (hit) return [hit.start, regionEnd(hit, rt)];
  const bar = Math.floor(at + EPS);
  return [bar, bar + 1];
}

/** Welke stukken van de tijdlijn (maten) uit take `takeId` klinken: om op de takebaan op te lichten. */
export function litSpans(comp: Region[], takeId: string, rt: RegionTime): [number, number][] {
  return comp.filter((x) => x.takeId === takeId && !x.mute).map((x) => [x.start, regionEnd(x, rt)] as [number, number]);
}
