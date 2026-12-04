// Samenvoegen en bijsnijden (stap 7 van docs/regions-ux.md): Heal (stukken die naadloos uit hetzelfde bestand komen
// worden weer één region), Join voor MIDI-blokken, bijsnijden tot de selectie of tot de cursor, en tab to transient.
// Geen React; het rekenwerk staat in scripts/verify-jointrim.ts. Wat niet naadloos is rekent de studio als nieuw
// bestand uit (consolideren via de motor, src/lib/offline.ts).

import { clipWindow, noteId, type MidiClip } from "./midi";
import { regionEnd, trimEnd, trimStart, type Region, type RegionTime } from "./regions";
import { clipEndTo, clipStartTo } from "./nudge";
import type { ClipBase } from "./drums";
import type { TimeMap } from "./tempoMap";

const EPS = 1e-6;

/** Of twee regions op elkaar aansluiten alsof ze nooit geknipt zijn: zelfde bestand, zelfde klank, geen fade ertussen. */
function seamless(a: Region, b: Region, rt: RegionTime): boolean {
  return (
    a.takeId === b.takeId &&
    Math.abs(b.offset - (a.offset + a.length)) < EPS &&
    Math.abs(b.start - regionEnd(a, rt)) < EPS &&
    !a.fadeOut &&
    !b.fadeIn &&
    (a.gainDb ?? 0) === (b.gainDb ?? 0) &&
    (a.pitch ?? 0) === (b.pitch ?? 0) &&
    !!a.mute === !!b.mute &&
    JSON.stringify(a.elastic ?? null) === JSON.stringify(b.elastic ?? null)
  );
}

/**
 * Heal: de gekozen regions (minstens twee, op volgorde) als één region als ze naadloos aansluiten; anders null (dan
 * consolideren). De eerste houdt zijn id, begin en fade in; de laatste geeft zijn fade out. Clip gain-lijnen gaan mee
 * (ze staan op seconden in het bestand).
 */
export function healRegions(regions: Region[], rt: RegionTime): Region | null {
  if (regions.length < 2) return null;
  const s = [...regions].sort((a, b) => a.start - b.start);
  for (let i = 1; i < s.length; i++) if (!seamless(s[i - 1], s[i], rt)) return null;
  const first = s[0];
  const last = s[s.length - 1];
  const line = s.flatMap((r) => r.gainLine ?? []).sort((a, b) => a.at - b.at);
  const out: Region = { ...first, length: last.offset + last.length - first.offset, fadeOut: last.fadeOut };
  if (last.fadeOutShape) out.fadeOutShape = last.fadeOutShape;
  else delete out.fadeOutShape;
  if (line.length) out.gainLine = line;
  return out;
}

/** Waar een consolidatie komt: van het begin van de eerste tot het eind van de laatste. */
export function spanOf(regions: Region[], rt: RegionTime): { from: number; to: number } {
  return { from: Math.min(...regions.map((r) => r.start)), to: Math.max(...regions.map((r) => regionEnd(r, rt))) };
}

/**
 * Join: MIDI-blokken als één blok van het begin van de eerste tot het eind van de laatste. Alleen wat in elk blok
 * te horen was gaat mee (zijn venster), noten en controllers op hun plek; de eerste houdt id en kleur.
 */
export function joinMidiClips(clips: MidiClip[], map: TimeMap): MidiClip | null {
  if (clips.length < 2) return null;
  const s = [...clips].sort((a, b) => a.start - b.start);
  const start = s[0].start;
  const end = Math.max(...s.map((c) => c.start + c.bars));
  const q = (bar: number) => (map.changes ? map.quartersBetween(start, bar) : (bar - start) * 4);
  const notes: MidiClip["notes"] = [];
  const cc: NonNullable<MidiClip["cc"]> = {};
  for (const c of s) {
    const [a, b] = clipWindow(c, map);
    const shift = q(c.start) - a;
    for (const n of c.notes) {
      if (n.start < a - 1e-9 || n.start >= b - 1e-9) continue;
      notes.push({ ...n, id: noteId(), start: n.start + shift, length: Math.min(n.length, b - n.start) });
    }
    for (const [lane, pts] of Object.entries(c.cc ?? {})) {
      const inside = (pts ?? []).filter((p) => p.at >= a - 1e-9 && p.at <= b + 1e-9).map((p) => ({ ...p, at: p.at + shift }));
      if (inside.length) cc[lane as keyof typeof cc] = [...(cc[lane as keyof typeof cc] ?? []), ...inside].sort((x, y) => x.at - y.at);
    }
  }
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const out: MidiClip = { id: s[0].id, start, bars: end - start, notes };
  if (Object.keys(cc).length) out.cc = cc;
  return out;
}

/** Een region bijsnijden tot `from`..`to` (maten). Null als hij er helemaal buiten ligt; ongewijzigd als hij erin past. */
export function trimRegionTo(r: Region, from: number, to: number, rt: RegionTime, sourceSeconds: number): Region | null {
  const end = regionEnd(r, rt);
  if (end <= from + EPS || r.start >= to - EPS) return null;
  let x = r;
  if (from > x.start + EPS) x = trimStart(x, from, rt);
  if (to < end - EPS) x = trimEnd(x, to, rt, sourceSeconds);
  return x;
}

/** Een blok (MIDI of patroon) bijsnijden tot `from`..`to`; null als het er buiten ligt. */
export function trimClipTo<C extends ClipBase>(c: C, from: number, to: number, map: TimeMap): C | null {
  if (c.start + c.bars <= from + EPS || c.start >= to - EPS) return null;
  let x = c;
  if (from > x.start + EPS) x = clipStartTo(x, from, map);
  if (to < x.start + x.bars - EPS) x = clipEndTo(x, to);
  return x;
}

/** Tab to transient: de eerste aanslag na (of voor, `dir` -1) de cursor; null als er geen is. */
export function nextTransient(times: number[], cursor: number, dir: 1 | -1): number | null {
  const eps = 1e-5;
  let best: number | null = null;
  for (const t of times) {
    if (dir > 0 ? t > cursor + eps && (best === null || t < best) : t < cursor - eps && (best === null || t > best)) best = t;
  }
  return best;
}
