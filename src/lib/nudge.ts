// Slip, nudge en Spot (stap 4 van docs/regions-ux.md). Geen React en geen browser: het rekenwerk staat in
// scripts/verify-nudge.ts.
//
// Nudge: een vaste stap per toets (milliseconden, beelden of een deel van een maat), zoals in Pro Tools en
// Logic. Een stap verschuift de region of het blok, de inhoud erin (slip) of één rand.
// Slip: het geluid schuift binnen dezelfde randen; alleen `offset` verandert, dus de clip gain-lijn en de
// warp-markers (seconden in het bestand) gaan mee met het geluid.
// Spot: plek, eind en lengte intypen, als maat.tel.tick, als tijd (1:23.5, 12.5 s, 250 ms) of als timecode
// (00:01:23:12). Met + of - ervoor is het een verschuiving vanaf wat er staat.

import type { ClipBase } from "./drums";
import { contentShift } from "./drums";
import { fileSec, regionEnd, trimEnd, trimStart, type Region, type RegionTime } from "./regions";
import type { TimeMap } from "./tempoMap";

export type NudgeUnit = "ms" | "frame" | "bar";
export interface NudgeStep {
  v: number;
  unit: NudgeUnit;
}

export const DEFAULT_NUDGE: NudgeStep = { v: 10, unit: "ms" };
/** De keuzes in het menu; een maat-stap is in maten (0,25 is een kwartnoot, ook in 6/8, zoals het raster). */
export const NUDGE_CHOICES: NudgeStep[] = [
  { v: 1, unit: "ms" },
  { v: 10, unit: "ms" },
  { v: 100, unit: "ms" },
  { v: 1, unit: "frame" },
  { v: 1 / 64, unit: "bar" },
  { v: 1 / 16, unit: "bar" },
  { v: 1 / 4, unit: "bar" },
  { v: 1, unit: "bar" },
];
/** Beelden per seconde zonder video in het project. */
export const DEFAULT_FPS = 30;
/** Het kortste drum- of MIDI-blok, in maten. */
export const MIN_CLIP = 0.25;

/** Een bewaarde stap nakijken; iets vreemds wordt de standaard. */
export function cleanNudge(x: unknown): NudgeStep {
  const s = x as Partial<NudgeStep> | null;
  if (!s || typeof s.v !== "number" || !(s.v > 0) || !Number.isFinite(s.v)) return DEFAULT_NUDGE;
  if (s.unit !== "ms" && s.unit !== "frame" && s.unit !== "bar") return DEFAULT_NUDGE;
  return { v: s.v, unit: s.unit };
}

export function sameNudge(a: NudgeStep, b: NudgeStep): boolean {
  return a.unit === b.unit && Math.abs(a.v - b.v) < 1e-9;
}

/** Hoe een stap heet: "10 ms", "1 frame", "1/16", "1 bar". */
export function nudgeLabel(s: NudgeStep): string {
  if (s.unit === "ms") return `${s.v} ms`;
  if (s.unit === "frame") return s.v === 1 ? "1 frame" : `${s.v} frames`;
  if (s.v >= 1) return s.v === 1 ? "1 bar" : `${s.v} bars`;
  const d = Math.round(1 / s.v);
  return Math.abs(1 / d - s.v) < 1e-9 ? `1/${d}` : `${s.v} bar`;
}

/** Waar maat `at` heen gaat met één stap in richting `dir` (1 of -1). */
export function nudgeAt(map: TimeMap, at: number, step: NudgeStep, dir: 1 | -1, fps = DEFAULT_FPS): number {
  if (step.unit === "bar") return at + dir * step.v;
  const sec = step.unit === "ms" ? step.v / 1000 : step.v / fps;
  return map.barAfter(at, dir * sec);
}

// ---------------------------------------------------------------- regions

/** De hele region een stap op of neer; vergrendeld blijft hij staan. Niet voor maat nul. */
export function nudgeRegion(r: Region, step: NudgeStep, dir: 1 | -1, rt: RegionTime, fps = DEFAULT_FPS): Region {
  if (r.locked) return r;
  return { ...r, start: Math.max(0, nudgeAt(rt.map, r.start, step, dir, fps)) };
}

/**
 * Het geluid binnen dezelfde randen schuiven: `fileDelta` seconden van het bestand naar rechts (later)
 * of links (negatief). Niet voor het begin van het bestand, niet voorbij het eind.
 */
export function slipRegion(r: Region, fileDelta: number, sourceSeconds: number): Region {
  if (r.locked) return r;
  const max = Math.max(0, sourceSeconds - r.length);
  const offset = Math.max(0, Math.min(max, r.offset - fileDelta));
  return Math.abs(offset - r.offset) < 1e-12 ? r : { ...r, offset };
}

/** Hoeveel seconden van het bestand één stap is, gemeten vanaf het begin van de region. */
export function stepInFile(r: Region, step: NudgeStep, rt: RegionTime, fps = DEFAULT_FPS): number {
  return fileSec(rt, r, r.start, nudgeAt(rt.map, r.start, step, 1, fps));
}

/** De inhoud een stap op of neer (slip). */
export function nudgeContent(r: Region, step: NudgeStep, dir: 1 | -1, rt: RegionTime, sourceSeconds: number, fps = DEFAULT_FPS): Region {
  return slipRegion(r, dir * stepInFile(r, step, rt, fps), sourceSeconds);
}

/** Eén rand een stap op of neer: het begin (zoals bijsnijden, het geluid blijft staan) of het eind. */
export function nudgeEdge(r: Region, edge: "start" | "end", step: NudgeStep, dir: 1 | -1, rt: RegionTime, sourceSeconds: number, fps = DEFAULT_FPS): Region {
  if (r.locked) return r;
  if (edge === "start") return trimStart(r, Math.max(0, nudgeAt(rt.map, r.start, step, dir, fps)), rt);
  return trimEnd(r, nudgeAt(rt.map, regionEnd(r, rt), step, dir, fps), rt, sourceSeconds);
}

// ---------------------------------------------------------------- drum- en MIDI-blokken

export function nudgeClip<C extends ClipBase>(c: C, step: NudgeStep, dir: 1 | -1, map: TimeMap, fps = DEFAULT_FPS): C {
  return { ...c, start: Math.max(0, nudgeAt(map, c.start, step, dir, fps)) };
}

/** De inhoud van een blok een stap op of neer: naar rechts is `offset` kleiner (het patroon begint later). */
export function nudgeClipContent<C extends ClipBase>(c: C, step: NudgeStep, dir: 1 | -1, map: TimeMap, fps = DEFAULT_FPS): C {
  const d = contentShift(map, c.start, nudgeAt(map, c.start, step, 1, fps));
  const offset = (c.offset ?? 0) - dir * d;
  if (Math.abs(offset) >= 1e-9) return { ...c, offset };
  const out: ClipBase = { ...c };
  delete out.offset;
  return out as C;
}

/** Een rand van een blok: het begin houdt de inhoud op zijn plek, het eind maakt het blok langer of korter. */
export function nudgeClipEdge<C extends ClipBase>(c: C, edge: "start" | "end", step: NudgeStep, dir: 1 | -1, map: TimeMap, fps = DEFAULT_FPS): C {
  return edge === "start" ? clipStartTo(c, nudgeAt(map, c.start, step, dir, fps), map) : clipEndTo(c, nudgeAt(map, c.start + c.bars, step, dir, fps));
}

/** Het begin van een blok naar maat `at` (de inhoud blijft liggen). */
export function clipStartTo<C extends ClipBase>(c: C, at: number, map: TimeMap): C {
  const end = c.start + c.bars;
  const st = Math.max(0, Math.min(end - MIN_CLIP, at));
  return { ...c, start: st, bars: end - st, offset: (c.offset ?? 0) + contentShift(map, c.start, st) };
}

/** Het eind van een blok naar maat `at`. */
export function clipEndTo<C extends ClipBase>(c: C, at: number): C {
  return { ...c, bars: Math.max(MIN_CLIP, at - c.start) };
}

// ---------------------------------------------------------------- Spot: lezen en tonen

/** Een plek als maat.tel.tick (een tel is een noemer-noot van de maatsoort, 960 ticks per tel). */
export function formatPos(map: TimeMap, bar: number): string {
  const p = map.bbt(bar);
  return `${p.bar}.${p.beat}.${String(p.tick).padStart(3, "0")}`;
}

/** Seconden: "2.50 s" (onder de tien met twee decimalen, anders een). */
export function formatSec(s: number): string {
  return s < 10 ? `${s.toFixed(2)} s` : s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
}

/** Een lengte in maten als maten.tellen(.ticks), gemeten in de maatsoort van `at`. */
export function formatBars(map: TimeMap, at: number, bars: number): string {
  const { num } = map.meterAt(at);
  const whole = Math.floor(bars + 1e-9);
  const beats = (bars - whole) * num;
  const beat = Math.floor(beats + 1e-9);
  const tick = Math.round((beats - beat) * 960);
  return tick ? `${whole}.${beat}.${String(Math.min(959, tick)).padStart(3, "0")}` : `${whole}.${beat}`;
}

/** Een duur: in seconden (tijd) of in maten (maat.tel). */
export type Dur = { sec: number } | { bars: number };

const NUM = String.raw`\d+(?:[.,]\d+)?`;

/** Een duur lezen: "250 ms", "1.5 s", "1:02.5", "12 f" (beelden), "2" of "1.2" of "0.0.480" (maten.tellen.ticks). */
export function parseDur(text: string, map: TimeMap, at: number, fps = DEFAULT_FPS): Dur | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  const n = (s: string) => Number(s.replace(",", "."));
  let m = t.match(new RegExp(`^(${NUM}) ?ms$`));
  if (m) return { sec: n(m[1]) / 1000 };
  m = t.match(new RegExp(`^(${NUM}) ?(?:s|sec)$`));
  if (m) return { sec: n(m[1]) };
  m = t.match(new RegExp(`^(${NUM}) ?(?:f|fr|frames?)$`));
  if (m) return { sec: n(m[1]) / fps };
  // Timecode uu:mm:ss:ff, of tijd (u:)mm:ss(.x).
  m = t.match(/^(\d+):(\d{1,2}):(\d{1,2})[:;](\d{1,2})$/);
  if (m) return Number(m[4]) < fps + 1e-9 ? { sec: Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / fps } : null;
  m = t.match(new RegExp(`^(?:(\\d+):)?(\\d+):(${NUM})$`));
  if (m) {
    const s = n(m[3]);
    if (s >= 60) return null;
    return { sec: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + s };
  }
  // Maten.tellen.ticks (ook met spaties of |).
  m = t.match(/^(\d+)(?:[. |](\d+))?(?:[. |](\d+))?$/);
  if (m) {
    const { num } = map.meterAt(at);
    const beat = Number(m[2] ?? 0);
    const tick = Number(m[3] ?? 0);
    if (beat >= num || tick >= 960) return null;
    return { bars: Number(m[1]) + (beat + tick / 960) / num };
  }
  return null;
}

/** Een plek lezen: maat.tel.tick (vanaf 1), een tijd of timecode vanaf het begin, of +/- een duur vanaf `cur`. */
export function parsePos(text: string, cur: number, map: TimeMap, fps = DEFAULT_FPS): number | null {
  const t = text.trim();
  if (!t) return null;
  const rel = t[0] === "+" || t[0] === "-" ? (t[0] === "+" ? 1 : -1) : 0;
  if (rel) {
    const d = parseDur(t.slice(1), map, cur, fps);
    if (!d) return null;
    const out = "sec" in d ? map.barAfter(cur, rel * d.sec) : cur + rel * d.bars;
    return Math.max(0, out);
  }
  const m = t.match(/^(\d+)(?:[. |](\d+))?(?:[. |](\d+))?$/);
  if (m) {
    const bar = Number(m[1]);
    if (bar < 1) return null;
    const { num } = map.meterAt(bar - 1);
    const beat = Number(m[2] ?? 1);
    const tick = Number(m[3] ?? 0);
    if (beat < 1 || beat > num || tick >= 960) return null;
    return bar - 1 + (beat - 1 + tick / 960) / num;
  }
  const d = parseDur(t, map, 0, fps);
  if (!d || !("sec" in d)) return null;
  return map.bar(d.sec);
}

/** Een nieuwe lengte lezen (ook +/- vanaf `cur`); geeft het eind in maten, vanaf `start`. */
export function parseLengthEnd(text: string, start: number, end: number, map: TimeMap, fps = DEFAULT_FPS): number | null {
  const t = text.trim();
  const rel = t[0] === "+" || t[0] === "-" ? (t[0] === "+" ? 1 : -1) : 0;
  const d = parseDur(rel ? t.slice(1) : t, map, start, fps);
  if (!d) return null;
  if (rel) return "sec" in d ? map.barAfter(end, rel * d.sec) : end + rel * d.bars;
  return "sec" in d ? map.barAfter(start, d.sec) : start + d.bars;
}

/** Een region naar een getypte plek (verschuiven, de lengte blijft). */
export function spotRegion(r: Region, start: number): Region {
  return r.locked ? r : { ...r, start: Math.max(0, start) };
}

/** Een getypt eind voor een region (bijsnijden of langer, niet voorbij het bestand). */
export function spotRegionEnd(r: Region, end: number, rt: RegionTime, sourceSeconds: number): Region {
  if (r.locked) return r;
  return trimEnd(r, Math.max(end, r.start), rt, sourceSeconds);
}

/** Een getypt begin in het bestand (slip naar een vaste plek). */
export function spotOffset(r: Region, offset: number, sourceSeconds: number): Region {
  return slipRegion(r, r.offset - offset, sourceSeconds);
}

