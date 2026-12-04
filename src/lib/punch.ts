// Punch in/out (docs/punch.md, lijst uit docs/gaten.md stap 1): opnemen alleen tussen twee punten terwijl het afspelen
// eerder begint en later ophoudt. De motor neemt de hele doorloop op (pre-roll, punch, post-roll); daarna wordt de take zo
// geknipt dat de region monster-exact op het punch-in-punt begint en op het punch-out-punt ophoudt. Wat ervoor en erna
// gespeeld is blijft verborgen in de take (een region naar links of rechts uittrekken laat het zien). Zonder React, zodat
// scripts/verify-punch.ts het narekent.

import type { TimeMap } from "./tempoMap";

/** Een punch-bereik in maten (zoals de lus). */
export interface PunchRange {
  from: number;
  to: number;
}

/** Hoeveel seconden voor en na een quick punch in de take blijven (de opname loopt de hele doorloop). */
export const QUICK_HANDLE_SEC = 2;
/** Korter dan dit is geen opname (een tik op de knop). */
export const MIN_PUNCH_SEC = 0.05;

/** Een stuk van een opnamebestand dat een take wordt, met de region erin. */
export interface PunchSegment {
  /** Van tot welk monster van het opnamebestand (voor nul: stilte ervoor). */
  fileFrom: number;
  fileTo: number;
  /** Waar in de take de region begint. */
  offsetMs: number;
  /** Hoe lang de region is (het punch-bereik, of tot waar de opname kwam). */
  lengthSec: number;
}

/**
 * Een punch van tijdbalkmonster `A` tot `B` uit een opname waarvan monster k op tijdbalkmonster `S + k` hoort (`frames`
 * lang). Met `handle` (seconden) blijft er hooguit zoveel voor en na in de take; zonder de hele opname. Null als er niets
 * van de punch in de opname zit.
 */
export function punchSegment(A: number, B: number, S: number, frames: number, sr: number, handle?: number): PunchSegment | null {
  const end = Math.min(B, S + frames);
  if (end - A < MIN_PUNCH_SEC * sr) return null;
  const a = A - S;
  const h = handle === undefined ? Infinity : Math.round(handle * sr);
  // Begon de opname pas na het punch-in-punt, dan stilte ervoor (zoals takeSegments in nativeSpec.ts).
  const fileFrom = a >= 0 ? Math.max(0, a - h) : a;
  const fileTo = Math.min(frames, B - S + h);
  return { fileFrom, fileTo, offsetMs: ((a - fileFrom) / sr) * 1000, lengthSec: (end - A) / sr };
}

/**
 * Wat de motor speelt bij een punch: vanaf `begin` (de pre-roll ervoor, niet voor maat 0), opnemen geldt van `from` tot
 * `stopAt`, en hij stopt na de post-roll (`stopAt`, niet na het eind van het stuk `total`).
 */
export function punchRun(punch: PunchRange, preSec: number, postSec: number, map: TimeMap, total: number): { begin: number; from: number; to: number; stopAt: number } {
  const from = Math.max(0, Math.min(punch.from, punch.to));
  const to = Math.max(from, Math.max(punch.from, punch.to));
  const begin = preSec > 0 ? Math.max(0, map.barAfter(from, -preSec)) : from;
  const stopAt = Math.max(to, Math.min(Math.max(total, to), postSec > 0 ? map.barAfter(to, postSec) : to));
  return { begin, from, to, stopAt };
}

/**
 * Quick punch: de momenten (tijdbalkmonsters) waarop opnemen aan en uit ging, in volgorde. Een even aantal is af; staat
 * hij bij het stoppen nog aan, dan sluit `stopAt` het laatste stuk. Gaten van nul en stukken in de verkeerde volgorde
 * vallen weg.
 */
export function quickPairs(toggles: number[], stopAt: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < toggles.length; i += 2) {
    const a = toggles[i];
    const b = i + 1 < toggles.length ? toggles[i + 1] : stopAt;
    if (b > a) out.push([a, b]);
  }
  return out;
}

/** Een lus in monsters van de tijdbalk: begin en lengte. */
export interface LoopFrames {
  start: number;
  len: number;
}

/**
 * Quick punch in een lus: de tijdbalk springt elke ronde terug, het opnamebestand loopt door. Een plek `f` (op de tijdbalk)
 * wordt "uitgerold": f plus een aantal hele lusrondes, het dichtst bij `ref` (de uitgerolde plek uit de status van de motor:
 * frame plus rondes maal de lengte). Zonder lus is het `f`.
 */
export function unwrapNear(f: number, ref: number, loop: LoopFrames | null): number {
  if (!loop || loop.len <= 0) return f;
  return f + Math.round((ref - f) / loop.len) * loop.len;
}

/**
 * De stukken van een quick punch (uitgerolde monsters, zie `unwrapNear`): elk paar van `quickPairs`, in een lus geknipt op
 * elke rondegrens. `a` en `b` zijn uitgerold (dus plekken in het opnamebestand plus het begin), `at` is waar het stuk op de
 * tijdbalk begint.
 */
export function quickPieces(toggles: number[], stopAt: number, loop: LoopFrames | null): { a: number; b: number; at: number }[] {
  const out: { a: number; b: number; at: number }[] = [];
  for (const [a, b] of quickPairs(toggles, stopAt)) {
    if (!loop || loop.len <= 0) {
      out.push({ a, b, at: a });
      continue;
    }
    let p = a;
    while (p < b) {
      const lap = Math.floor((p - loop.start) / loop.len);
      const lapEnd = loop.start + (lap + 1) * loop.len;
      const q = Math.min(b, lapEnd);
      out.push({ a: p, b: q, at: p - Math.max(0, lap) * loop.len });
      p = q;
    }
  }
  return out;
}

/** Een punch-bereik dat klopt: hooguit binnen het stuk, minstens een 1/64 maat. Null als het niets is. */
export function cleanPunch(x: unknown): PunchRange | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.from !== "number" || typeof o.to !== "number" || !Number.isFinite(o.from) || !Number.isFinite(o.to)) return null;
  const from = Math.max(0, Math.min(o.from, o.to));
  const to = Math.max(o.from, o.to);
  return to - from >= 1 / 64 ? { from, to } : null;
}
