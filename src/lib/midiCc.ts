// Aanslag en controllers in een MIDI-blok (stap 3 van docs/pianoroll.md). CC's, pitch bend, aftertouch en
// program change staan als punten in het blok (`MidiClip.cc`), in tellen van de inhoud zoals noten. Een punt
// houdt zijn waarde tot het volgende; met `ramp` glijdt de waarde vanaf het vorige punt. De motor krijgt ze als
// losse events in seconden (`ccInSeconds`) en stuurt ze naar plug-ins (CLAP, VST3, AU) en externe MIDI. Het
// eigen instrument kent geen controllers, behalve sustain: dat worden langere noten (`sustainNotes`).
// Geen React, geen CSS: verify:theory laadt dit bestand (scripts/verify-midicc.ts).

import { BEATS_PER_BAR, clipWindow, type MidiClip, type Note } from "./midi";
import type { TimeMap } from "./tempoMap";

export interface CcPoint {
  /** In tellen vanaf het begin van de inhoud van het blok. */
  at: number;
  /** 0 tot 127; pitch bend 0 tot 16383 (8192 is het midden). */
  v: number;
  /** Glijden vanaf het vorige punt in plaats van springen. */
  ramp?: boolean;
}

/** Een baan: "cc<n>" (0 tot 119), "bend", "pressure" (kanaal-aftertouch) of "program". */
export type CcLane = `cc${number}` | "bend" | "pressure" | "program";
export type CcLanes = Partial<Record<CcLane, CcPoint[]>>;

/** Wat de motor krijgt: [seconde, soort (0 cc, 1 pitch bend, 2 aftertouch, 3 program), cc-nummer, waarde]. */
export type CcEvent = [number, number, number, number];

/** De banen die de piano roll standaard aanbiedt, in deze volgorde. */
export const COMMON_LANES: CcLane[] = ["cc1", "cc11", "cc64", "bend", "pressure", "cc7", "cc10", "program"];

export function isLane(k: string): k is CcLane {
  if (k === "bend" || k === "pressure" || k === "program") return true;
  const m = /^cc(\d{1,3})$/.exec(k);
  return !!m && Number(m[1]) <= 119;
}

/** Het hoogste getal van een baan. */
export const laneMax = (k: CcLane) => (k === "bend" ? 16383 : 127);
/** Waar een controller staat zonder punten (na "alles uit" of aan het begin). */
export function laneDefault(k: CcLane): number {
  if (k === "bend") return 8192;
  if (k === "cc7") return 100;
  if (k === "cc10") return 64;
  if (k === "cc11") return 127;
  return 0;
}
/** Pedalen springen altijd (aan of uit); program change ook. */
export const stepsOnly = (k: CcLane) => k === "program" || k === "cc64" || k === "cc66" || k === "cc67";

function clampV(k: CcLane, v: number) {
  return Math.max(0, Math.min(laneMax(k), Math.round(v)));
}

/** Netjes: oplopend, geen twee punten op dezelfde plek (de laatste wint), waarden begrensd. Leeg: undefined. */
export function cleanPoints(k: CcLane, pts: CcPoint[] | undefined): CcPoint[] | undefined {
  if (!pts?.length) return undefined;
  const out: CcPoint[] = [];
  for (const p of [...pts].filter((p) => Number.isFinite(p.at) && Number.isFinite(p.v)).sort((a, b) => a.at - b.at)) {
    const q: CcPoint = { at: Math.max(0, Math.round(p.at * 1e6) / 1e6), v: clampV(k, p.v), ...(p.ramp && !stepsOnly(k) ? { ramp: true } : {}) };
    if (out.length && Math.abs(out[out.length - 1].at - q.at) < 1e-6) out[out.length - 1] = q;
    else out.push(q);
  }
  // Het eerste punt heeft niets om vanaf te glijden.
  if (out[0]?.ramp) out[0] = { at: out[0].at, v: out[0].v };
  return out.length ? out : undefined;
}

/** De waarde op tel `at` (inhoud): het laatste punt ervoor, of glijdend naar het volgende. Zonder punt ervoor: null. */
export function valueAt(pts: CcPoint[] | undefined, at: number): number | null {
  if (!pts?.length || at < pts[0].at) return null;
  let i = 0;
  while (i + 1 < pts.length && pts[i + 1].at <= at) i++;
  const p = pts[i];
  const q = pts[i + 1];
  if (q?.ramp && q.at > p.at) return p.v + ((q.v - p.v) * (at - p.at)) / (q.at - p.at);
  return p.v;
}

/**
 * Een blok als events in tellen (vanaf het begin van het blok op de tijdlijn), alleen wat in zijn venster valt.
 * Aan het begin van het venster de waarde die daar geldt als er een punt voor ligt (anders zou een geknipt
 * blok met de stand van ervoor beginnen). Een glijdend stuk wordt een event per verandering, hooguit een per
 * `minStep` tellen.
 */
export function clipCcBeats(c: MidiClip, k: CcLane, map?: TimeMap, minStep = 1 / 32): [number, number][] {
  const pts = c.cc?.[k];
  if (!pts?.length) return [];
  const [a, b] = clipWindow(c, map);
  const out: [number, number][] = [];
  const push = (at: number, v: number) => {
    const r = Math.round(v);
    if (out.length && out[out.length - 1][1] === r) return;
    if (out.length && Math.abs(out[out.length - 1][0] - (at - a)) < 1e-9) out[out.length - 1][1] = r;
    else out.push([at - a, r]);
  };
  const v0 = valueAt(pts, a);
  if (v0 !== null && pts[0].at < a - 1e-9) push(a, v0);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.at >= b - 1e-9) break;
    const prev = pts[i - 1];
    if (p.ramp && prev && p.at > a) {
      // Glijden: van het vorige punt (of het begin van het venster) tot hier, in stapjes.
      const from = Math.max(prev.at, a);
      const steps = Math.max(1, Math.min(Math.abs(p.v - prev.v), Math.floor((p.at - from) / minStep)));
      for (let s = 1; s <= steps; s++) {
        const at = from + ((p.at - from) * s) / steps;
        if (at >= b - 1e-9) break;
        push(at, valueAt(pts, at) ?? p.v);
      }
      continue;
    }
    if (p.at >= a - 1e-9) push(p.at, p.v);
  }
  return out;
}

const KIND: Record<string, number> = { bend: 1, pressure: 2, program: 3 };
/** Soort en nummer van een baan voor de motor. */
export function laneCode(k: CcLane): [number, number] {
  return k in KIND ? [KIND[k], 0] : [0, Number(k.slice(2))];
}

/** Alle controllers van de blokken van een spoor in seconden, voor de motor. Gesorteerd op tijd. */
export function ccInSeconds(clips: MidiClip[] | undefined, map: TimeMap): CcEvent[] {
  const out: CcEvent[] = [];
  for (const c of clips ?? []) {
    if (!c.cc) continue;
    const at = map.sec(c.start);
    const beat = map.barSeconds(0) / BEATS_PER_BAR;
    for (const k of Object.keys(c.cc) as CcLane[]) {
      if (!isLane(k)) continue;
      const [kind, num] = laneCode(k);
      for (const [q, v] of clipCcBeats(c, k, map)) {
        const sec = map.constant ? at + q * beat : at + map.secOfQuarters(c.start, 0, q);
        out.push([Math.round(sec * 1e9) / 1e9, kind, num, v]);
      }
    }
  }
  return out.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
}

/**
 * Sustain (CC 64) voor een instrument zonder controllers: een noot die eindigt terwijl het pedaal in is (64 of
 * meer) klinkt door tot het pedaal omhoog gaat. `pedal` zijn de CC 64-events van het spoor [seconde, waarde].
 */
export function sustainNotes<N extends { start: number; length: number }>(notes: N[], pedal: [number, number][]): N[] {
  if (!pedal.length) return notes;
  return notes.map((n) => {
    const end = n.start + n.length;
    let down = false;
    for (const [t, v] of pedal) {
      if (t > end + 1e-9) break;
      down = v >= 64;
    }
    if (!down) return n;
    const up = pedal.find(([t, v]) => t > end + 1e-9 && v < 64);
    return { ...n, length: (up ? up[0] : end) - n.start };
  });
}

// ------------------------------------------------------------ punten bewerken

/** Een punt erbij (of vervangen op dezelfde plek). */
export function addCc(k: CcLane, pts: CcPoint[] | undefined, p: CcPoint): CcPoint[] {
  return cleanPoints(k, [...(pts ?? []).filter((q) => Math.abs(q.at - p.at) > 1e-6), p]) ?? [];
}

/** Punt `i` naar een nieuwe plek en waarde, nooit voorbij zijn buren. */
export function moveCc(k: CcLane, pts: CcPoint[], i: number, at: number, v: number): CcPoint[] {
  const lo = i > 0 ? pts[i - 1].at + 1e-4 : 0;
  const hi = i < pts.length - 1 ? pts[i + 1].at - 1e-4 : Infinity;
  const out = pts.slice();
  out[i] = { ...pts[i], at: Math.max(lo, Math.min(hi, at)), v: clampV(k, v) };
  return out;
}

/** Punten weg (op index). */
export function removeCc(k: CcLane, pts: CcPoint[], idx: number[]): CcPoint[] | undefined {
  const set = new Set(idx);
  return cleanPoints(k, pts.filter((_, i) => !set.has(i)));
}

/**
 * Tekenen met het potlood of een lijn: alles tussen `from` en `to` (tellen) wordt vervangen. Een lijn (`line`)
 * is twee punten, de tweede glijdend; uit de vrije hand (`free`, oplopende [tel, waarde]) een punt per `step` tellen.
 */
export function drawCc(k: CcLane, pts: CcPoint[] | undefined, from: number, to: number, draw: { line: [number, number] } | { free: [number, number][] }, step = 1 / 16): CcPoint[] | undefined {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const keep = (pts ?? []).filter((p) => p.at < a - 1e-6 || p.at > b + 1e-6);
  let add: CcPoint[];
  if ("line" in draw) {
    const [v0, v1] = from <= to ? draw.line : [draw.line[1], draw.line[0]];
    // Begint de lijn op een punt met dezelfde waarde, dan blijft dat punt (en of het glijdt) staan.
    const on = (pts ?? []).find((p) => Math.abs(p.at - a) < 1e-6 && p.v === v0);
    add = stepsOnly(k) || Math.abs(b - a) < 1e-6 ? [on ?? { at: a, v: v0 }] : [on ?? { at: a, v: v0 }, { at: b, v: v1, ramp: true }];
  } else {
    add = [];
    let last = -Infinity;
    for (const [at, v] of draw.free) {
      const g = Math.round(at / step) * step;
      if (g - last < step - 1e-9) {
        if (add.length) add[add.length - 1].v = v;
        continue;
      }
      add.push({ at: g, v });
      last = g;
    }
  }
  return cleanPoints(k, [...keep, ...add]);
}

/** De banen van een blok met baan `k` vervangen (leeg: de baan weg; geen banen: undefined). */
export function withLane(cc: CcLanes | undefined, k: CcLane, pts: CcPoint[] | undefined): CcLanes | undefined {
  const next: CcLanes = { ...cc };
  const clean = cleanPoints(k, pts);
  if (clean?.length) next[k] = clean;
  else delete next[k];
  return Object.keys(next).length ? next : undefined;
}

/** Punten tussen `from` en `to` (tellen) weg. */
export function clearCc(k: CcLane, pts: CcPoint[] | undefined, from: number, to: number): CcPoint[] | undefined {
  return cleanPoints(k, (pts ?? []).filter((p) => p.at < from - 1e-6 || p.at > to + 1e-6));
}

/** Uitdunnen: punten die op de rechte lijn tussen hun buren liggen (binnen `tol`) weg. Sprongen blijven. */
export function thinCc(k: CcLane, pts: CcPoint[] | undefined, tol = 1): CcPoint[] | undefined {
  if (!pts || pts.length < 3) return cleanPoints(k, pts);
  const out: CcPoint[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1];
    const p = pts[i];
    const c = pts[i + 1];
    const same = p.v === a.v && (c.v === p.v || !c.ramp);
    const onLine = p.ramp && c.ramp && c.at > a.at && Math.abs(a.v + ((c.v - a.v) * (p.at - a.at)) / (c.at - a.at) - p.v) <= tol;
    if (same || onLine) continue;
    out.push(p);
  }
  out.push(pts[pts.length - 1]);
  return cleanPoints(k, out);
}

/** Een blok knippen of bijsnijden houdt alle punten (zoals noten): het venster bepaalt wat klinkt. Kopiëren van punten tussen `from` en `to`, verschoven naar 0. */
export function copyCc(pts: CcPoint[] | undefined, from: number, to: number): CcPoint[] {
  return (pts ?? []).filter((p) => p.at >= from - 1e-6 && p.at <= to + 1e-6).map((p) => ({ ...p, at: p.at - from }));
}

// ------------------------------------------------------------ aanslag

const vel = (v: number) => Math.max(1, Math.min(127, Math.round(v)));

/** Gereedschap voor de aanslag van de gekozen noten (of alle als `ids` leeg is). */
export type VelTool =
  | { kind: "scale"; pct: number }
  | { kind: "add"; d: number }
  | { kind: "set"; v: number }
  | { kind: "ramp"; from: number; to: number }
  | { kind: "compress"; pct: number }
  | { kind: "random"; amount: number; seed: number };

export function velTool(notes: Note[], ids: ReadonlySet<string>, t: VelTool, field: "vel" | "rel" = "vel"): Note[] {
  const pick = (n: Note) => !ids.size || ids.has(n.id);
  const chosen = notes.filter(pick);
  if (!chosen.length) return notes;
  const get = (n: Note) => (field === "rel" ? (n.rel ?? 64) : n.vel);
  const order = [...chosen].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const first = order[0].start;
  const last = order[order.length - 1].start;
  const mean = chosen.reduce((s, n) => s + get(n), 0) / chosen.length;
  let seed = t.kind === "random" ? t.seed >>> 0 || 1 : 1;
  const rnd = () => {
    // xorshift32: dezelfde zaad geeft dezelfde uitkomst (één undo-stap, na te rekenen).
    seed ^= seed << 13;
    seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed / 4294967296;
  };
  const next = new Map<string, number>();
  for (const n of order) {
    const v = get(n);
    let w = v;
    if (t.kind === "scale") w = (v * t.pct) / 100;
    else if (t.kind === "add") w = v + t.d;
    else if (t.kind === "set") w = t.v;
    else if (t.kind === "ramp") w = last > first ? t.from + ((t.to - t.from) * (n.start - first)) / (last - first) : t.from;
    else if (t.kind === "compress") w = mean + ((v - mean) * t.pct) / 100;
    else if (t.kind === "random") w = v + (rnd() * 2 - 1) * t.amount;
    next.set(n.id, vel(w));
  }
  return notes.map((n) => (next.has(n.id) ? { ...n, [field]: next.get(n.id)! } : n));
}
