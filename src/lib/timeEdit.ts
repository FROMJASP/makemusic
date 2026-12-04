// Tijd invoegen en weghalen over het hele stuk (stap 8 van docs/regions-ux.md), zoals Insert Silence en
// Delete Time in Pro Tools, Logic, Cubase en Ableton. Geen React: het rekenwerk staat in scripts/verify-timeedit.ts.
//
// Altijd in hele maten: delen (markers), akkoorden en maatsoorten liggen in hele maten, dus een half
// maatje invoegen zou die uit de pas laten lopen. Wat schuift:
// - regions, MIDI-blokken en drumblokken (ook in de andere comps en op weggehaalde sporen): wat over de plek
//   heen hangt wordt geknipt, het rechterdeel schuift mee. Vergrendeld en het geluid van de video knippen niet.
// - tempo- en maatsoortpunten, delen met hun akkoorden, automation (de waarde blijft gelijk in de nieuwe maten),
//   de video, notities met een plek (`attrs.at`), de oude lus.
// De regel voor wat precies op de plek ligt: inhoud (regions, blokken, automation) schuift mee; een marker
// (deel, tempo, maatsoort, notitie) ook, behalve op maat 0, want daar is geen "ervoor".
// Studiostand (cursor, selectie, lus) staat niet in SongData-bewerking maar gaat via `mapInsert`/`mapRemove`.

import { type AutoPoint, type Automation, sorted, valueAt } from "./automation";
import { cropClip, cropRegion } from "./rangeEdit";
import { regionEnd, type Region, type RegionTime } from "./regions";
import type { Bar, SongData } from "./song";
import { cleanMeters, cleanTempos, timeMap, type MeterPoint, type TempoPoint, type TimeMap } from "./tempoMap";
import type { ClipBase } from "./drums";
import type { PMNode } from "./notes";
import { mapMarkers } from "./markers";

const EPS = 1e-9;
/** Waar een tempo-ramp ophoudt als er vlak erna een sprong komt (twee punten op één plek kan niet). */
export const RAMP_GAP = 1 / 960;

export interface TimeEditCtx {
  /** Region-tijd van het stuk vóór de bewerking (`regionTime(d, takes)`). */
  rt: RegionTime;
  /** Nieuwe id voor het rechterdeel van een geknipt stuk. */
  newId: () => string;
}

// ---------------------------------------------------------------- plekken

/** Een plek na invoegen van `n` maten op `at`. `marker`: op maat 0 blijft hij staan. */
export function mapInsert(pos: number, at: number, n: number, marker = false): number {
  if (pos > at + EPS) return pos + n;
  if (pos >= at - EPS && !(marker && at <= EPS)) return pos + n;
  return pos;
}

/** Een plek na weghalen van maat `from` tot `to`: erna schuift terug, erin komt op `from`. */
export function mapRemove(pos: number, from: number, to: number): number {
  if (pos >= to - EPS) return pos - (to - from);
  if (pos > from) return from;
  return pos;
}

/** Een bereik (selectie, lus) na weghalen; null als er niets van overblijft. */
export function rangeAfterRemove(r: { from: number; to: number } | null | undefined, from: number, to: number) {
  if (!r) return r ?? null;
  const a = mapRemove(r.from, from, to);
  const b = mapRemove(r.to, from, to);
  return b - a > 1e-6 ? { from: a, to: b } : null;
}

/** Een bereik (lus) na invoegen: beide randen als marker. */
export function rangeAfterInsert(r: { from: number; to: number } | null | undefined, at: number, n: number) {
  if (!r) return r ?? null;
  return { from: mapInsert(r.from, at, n, true), to: mapInsert(r.to, at, n, true) };
}

// ---------------------------------------------------------------- regions en blokken

/** `keep`: stukken die niet geknipt mogen worden (vergrendeld, het geluid van de video). */
export function insertRegions(list: Region[], at: number, n: number, ctx: TimeEditCtx, keep: (r: Region) => boolean = (r) => !!r.locked): Region[] {
  const out: Region[] = [];
  for (const r of list) {
    const end = regionEnd(r, ctx.rt);
    if (r.start >= at - EPS) out.push({ ...r, start: r.start + n });
    else if (end <= at + EPS || keep(r)) out.push(r);
    else {
      const left = cropRegion(r, -Infinity, at, ctx.rt);
      const right = cropRegion(r, at, Infinity, ctx.rt, ctx.newId());
      if (left) out.push(left);
      if (right) out.push({ ...right, start: right.start + n });
    }
  }
  return out.sort((p, q) => p.start - q.start);
}

export function removeRegions(list: Region[], from: number, to: number, ctx: TimeEditCtx, keep: (r: Region) => boolean = (r) => !!r.locked): Region[] {
  const out: Region[] = [];
  for (const r of list) {
    const end = regionEnd(r, ctx.rt);
    if (end <= from + EPS) out.push(r);
    else if (keep(r)) out.push({ ...r, start: mapRemove(r.start, from, to) });
    else {
      const left = cropRegion(r, -Infinity, from, ctx.rt);
      const right = cropRegion(r, to, Infinity, ctx.rt, left ? ctx.newId() : r.id);
      if (left) out.push(left);
      if (right) out.push({ ...right, start: right.start - (to - from) });
    }
  }
  return out.sort((p, q) => p.start - q.start);
}

export function insertClips<C extends ClipBase>(list: C[], at: number, n: number, map: TimeMap, newId: () => string): C[] {
  const out: C[] = [];
  for (const c of list) {
    if (c.start >= at - EPS) out.push({ ...c, start: c.start + n });
    else if (c.start + c.bars <= at + EPS) out.push(c);
    else {
      const left = cropClip(c, -Infinity, at, map);
      const right = cropClip(c, at, Infinity, map, newId());
      if (left) out.push(left);
      if (right) out.push({ ...right, start: right.start + n });
    }
  }
  return out.sort((p, q) => p.start - q.start);
}

export function removeClips<C extends ClipBase>(list: C[], from: number, to: number, map: TimeMap, newId: () => string): C[] {
  const out: C[] = [];
  for (const c of list) {
    if (c.start + c.bars <= from + EPS) out.push(c);
    else {
      const left = cropClip(c, -Infinity, from, map);
      const right = cropClip(c, to, Infinity, map, left ? newId() : c.id);
      if (left) out.push(left);
      if (right) out.push({ ...right, start: right.start - (to - from) });
    }
  }
  return out.sort((p, q) => p.start - q.start);
}

// ---------------------------------------------------------------- automation

/** Punten na invoegen: in de nieuwe maten blijft de waarde die op `at` gold. */
export function insertPoints(points: AutoPoint[], at: number, n: number): AutoPoint[] {
  if (!points.length) return points;
  const pts = sorted(points);
  const left = pts.filter((p) => p.at < at - EPS);
  const right = pts.filter((p) => p.at >= at - EPS).map((p) => ({ ...p, at: p.at + n }));
  if (!left.length || !right.length) return [...left, ...right];
  const v = valueAt(pts, at);
  const out = [...left, { at, v }];
  if (!(right[0].at <= at + n + EPS && right[0].v === v)) out.push({ at: at + n, v });
  return tidyPoints([...out, ...right]);
}

/** Punten na weghalen: voor `from` en na `to` precies wat er was; op `from` zo nodig een sprong. */
export function removePoints(points: AutoPoint[], from: number, to: number): AutoPoint[] {
  if (!points.length) return points;
  const pts = sorted(points);
  const len = to - from;
  const left = pts.filter((p) => p.at < from - EPS);
  const mid = pts.filter((p) => p.at >= from - EPS && p.at < to - EPS);
  const right = pts.filter((p) => p.at >= to - EPS).map((p) => ({ ...p, at: Math.max(from, p.at - len) }));
  if (!mid.length && !(left.length && right.length)) return [...left, ...right];
  const v1 = valueAt(pts, from);
  const v2 = valueAt(pts, to);
  const out = [...left, { at: from, v: v1 }];
  if (v2 !== v1) out.push({ at: from, v: v2 });
  return tidyPoints([...out, ...right]);
}

/** Dubbele punten weg: twee gelijke na elkaar, of een middelste van drie op dezelfde plek. */
function tidyPoints(pts: AutoPoint[]): AutoPoint[] {
  const out: AutoPoint[] = [];
  for (const p of pts) {
    const a = out[out.length - 1];
    if (a && Math.abs(a.at - p.at) < EPS && a.v === p.v) continue;
    const b = out[out.length - 2];
    if (a && b && Math.abs(a.at - p.at) < EPS && Math.abs(b.at - p.at) < EPS) out.pop();
    out.push(p);
  }
  return out;
}

export function mapAutomation(a: Automation | undefined, fn: (pts: AutoPoint[]) => AutoPoint[]): Automation | undefined {
  if (!a) return a;
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, fn(v)]));
}

// ---------------------------------------------------------------- tempo en maatsoort

/** Tempo na invoegen: de nieuwe maten houden het tempo dat op `at` gold; een ramp erover blijft dezelfde. */
export function insertTempos(map: TimeMap, at: number, n: number): TempoPoint[] {
  const pts = map.tempos;
  const left = pts.filter((p) => p.bar < at - EPS);
  const right = pts.filter((p) => p.bar >= at - EPS).map((p) => ({ ...p, bar: p.bar + n }));
  const out: TempoPoint[] = [...left];
  // Een ramp die over `at` loopt (of daar eindigt): tot `at` gelijk, dan vast in de nieuwe maten, dan verder vanaf at + n.
  if (right[0]?.ramp) {
    const v = map.bpmAt(at);
    // Op maat 0 is het begintempo geen punt (`bpm`): dan alleen het punt na de nieuwe maten.
    if (at > EPS) out.push({ bar: at, bpm: v, ramp: true });
    if (right[0].bar > at + n + EPS) out.push({ bar: at + n, bpm: v });
  }
  return cleanTempos([...out, ...right]);
}

/**
 * Tempo na weghalen: voor `from` en vanaf `to` (nu `from`) precies wat er was. Liep er een ramp de weggehaalde
 * maten in en springt het tempo op `from`, dan houdt die ramp `RAMP_GAP` eerder op (twee punten op één plek kan niet).
 */
export function removeTempos(map: TimeMap, from: number, to: number): TempoPoint[] {
  const pts = map.tempos;
  const len = to - from;
  const left = pts.filter((p) => p.bar < from - EPS);
  const right = pts.filter((p) => p.bar >= to - EPS).map((p) => ({ ...p, bar: p.bar - len }));
  // Een ramp die precies op `to` eindigde is helemaal weg: dat punt is dan een gewone sprong.
  if (right[0] && right[0].bar <= from + EPS && right[0].ramp) right[0] = { bar: right[0].bar, bpm: right[0].bpm };
  const next = pts.find((p) => p.bar >= from - EPS);
  const rampIn = from > EPS && !!next?.ramp;
  const before = map.bpmAt(from);
  const after = map.bpmAt(to);
  const segBefore = rampIn ? before : (left[left.length - 1]?.bpm ?? map.bpm);
  const crossesTo = !!right[0]?.ramp;
  const atFrom = !!right[0] && right[0].bar <= from + EPS;
  const jump = from > EPS && !atFrom && (crossesTo || Math.abs(after - segBefore) > 1e-9);
  const out: TempoPoint[] = [...left];
  if (rampIn) {
    const end = jump || atFrom ? from - RAMP_GAP : from;
    out.push({ bar: end, bpm: map.bpmAt(end), ramp: true });
  }
  if (jump) out.push({ bar: from, bpm: after });
  return cleanTempos([...out, ...right]);
}

/** Het tempo op maat 0 na weghalen vanaf 0 (dat is `bpm`, geen punt). */
export function bpmAfterRemove(map: TimeMap, from: number, to: number): number {
  return from <= EPS ? map.bpmAt(to) : map.bpm;
}

export function insertMeters(map: TimeMap, at: number, n: number): MeterPoint[] {
  return cleanMeters(map.meters.map((m) => ({ ...m, bar: mapInsert(m.bar, at, n, true) })));
}

export function removeMeters(map: TimeMap, from: number, to: number): MeterPoint[] {
  const len = to - from;
  const keep = map.meters.filter((m) => m.bar < from || m.bar >= to).map((m) => ({ ...m, bar: m.bar >= to ? m.bar - len : m.bar }));
  const after = map.meterAt(to);
  const was = from > 0 ? map.meterAt(from - 1) : { num: 4, den: 4 };
  const hasAt = keep.some((m) => m.bar === from);
  if (!hasAt && (after.num !== was.num || after.den !== was.den)) keep.push({ bar: from, num: after.num, den: after.den });
  return cleanMeters(keep);
}

// ---------------------------------------------------------------- delen (markers en akkoorden)

const emptyBar = (): Bar => ({ chord: "" });

/** `n` lege maten op maat `at`: aan het eind van het deel ervoor (op maat 0: in het eerste deel). */
export function insertBars(d: SongData, at: number, n: number): void {
  const secs = d.sections;
  if (!secs.length) return;
  const fresh = () => Array.from({ length: n }, emptyBar);
  if (at <= 0) return void secs[0].bars.splice(0, 0, ...fresh());
  let start = 0;
  for (const s of secs) {
    const len = s.bars.length;
    // `at` ligt na het begin van dit deel; precies op zijn eind: achteraan (het volgende deel schuift mee).
    if (at <= start + len) return void s.bars.splice(at - start, 0, ...fresh());
    start += len;
  }
  secs[secs.length - 1].bars.push(...fresh());
}

/** Maat `from` tot `to` weg; lege delen verdwijnen, maar er blijft altijd één maat. */
export function removeBars(d: SongData, from: number, to: number): void {
  let start = 0;
  for (const s of d.sections) {
    const len = s.bars.length;
    const a = Math.max(0, from - start);
    const b = Math.min(len, to - start);
    if (b > a) s.bars.splice(a, b - a);
    start += len;
  }
  const kept = d.sections.filter((s) => s.bars.length);
  if (!kept.length) {
    d.sections = [{ ...d.sections[0], bars: [emptyBar()] }];
    return;
  }
  d.sections = kept;
}

// ---------------------------------------------------------------- notities

function mapNoteDoc(doc: PMNode, fn: (at: number) => number): PMNode {
  if (!doc.content?.some((b) => typeof b.attrs?.at === "number")) return doc;
  return {
    ...doc,
    content: doc.content.map((b) => (typeof b.attrs?.at === "number" ? { ...b, attrs: { ...b.attrs, at: fn(b.attrs.at as number) } } : b)),
  };
}

// ---------------------------------------------------------------- het hele stuk

/** Of een region het geluid van de video is (die knippen we niet: de video zelf kan niet in stukken). */
function videoAudio(d: SongData) {
  const v = d.video;
  return (trackId: string) => (r: Region) => !!r.locked || (!!v?.audioTake && trackId === v.audioTrack && r.takeId === v.audioTake);
}

/** `n` hele maten stilte op maat `at`, over het hele stuk. Bewerkt `d` (een draft in `update`). */
export function insertTime(d: SongData, at: number, n: number, ctx: TimeEditCtx, opts: { bars?: boolean } = {}): void {
  at = Math.max(0, Math.round(at));
  n = Math.round(n);
  if (n < 1) return;
  const map = timeMap(d);
  const keepOf = videoAudio(d);
  if (d.regions) d.regions = Object.fromEntries(Object.entries(d.regions).map(([t, l]) => [t, insertRegions(l, at, n, ctx, keepOf(t))]));
  if (d.comps)
    for (const [t, c] of Object.entries(d.comps)) c.sets = c.sets.map((s, i) => (i === c.active ? s : { ...s, regions: insertRegions(s.regions, at, n, ctx, keepOf(t)) }));
  if (d.drumClips) d.drumClips = Object.fromEntries(Object.entries(d.drumClips).map(([t, l]) => [t, insertClips(l, at, n, map, ctx.newId)]));
  if (d.midiClips) d.midiClips = Object.fromEntries(Object.entries(d.midiClips).map(([t, l]) => [t, insertClips(l, at, n, map, ctx.newId)]));
  if (d.tracks) d.tracks = d.tracks.map((t) => (t.automation ? { ...t, automation: mapAutomation(t.automation, (p) => insertPoints(p, at, n)) } : t));
  if (d.mix?.masterAutomation) d.mix = { ...d.mix, masterAutomation: mapAutomation(d.mix.masterAutomation, (p) => insertPoints(p, at, n)) };
  if (map.tempos.length) d.tempos = insertTempos(map, at, n);
  if (map.meters.length) d.meters = insertMeters(map, at, n);
  // Zonder `bars: false` komen er lege maten in het deel ervoor; de arranger zet er zelf een heel deel neer.
  if (opts.bars !== false) insertBars(d, at, n);
  if (d.notes) d.notes = d.notes.map((x) => ({ ...x, doc: mapNoteDoc(x.doc, (p) => mapInsert(p, at, n, true)) }));
  if (d.markers?.length) d.markers = mapMarkers(d.markers, (p) => mapInsert(p, at, n, true));
  if (d.loop) d.loop = rangeAfterInsert(d.loop, at, n);
  if (d.video) {
    const vb = map.bar(d.video.start);
    const nb = mapInsert(vb, at, n);
    if (nb !== vb) d.video = { ...d.video, start: timeMap(d).sec(nb) };
  }
}

/** Maat `from` tot `to` (hele maten) weg uit het hele stuk; wat erna komt schuift terug. Bewerkt `d`. */
export function removeTime(d: SongData, from: number, to: number, ctx: TimeEditCtx): void {
  from = Math.max(0, Math.round(from));
  to = Math.round(to);
  if (to - from < 1) return;
  const map = timeMap(d);
  const keepOf = videoAudio(d);
  if (d.regions) d.regions = Object.fromEntries(Object.entries(d.regions).map(([t, l]) => [t, removeRegions(l, from, to, ctx, keepOf(t))]));
  if (d.comps)
    for (const [t, c] of Object.entries(d.comps)) c.sets = c.sets.map((s, i) => (i === c.active ? s : { ...s, regions: removeRegions(s.regions, from, to, ctx, keepOf(t)) }));
  if (d.drumClips) d.drumClips = Object.fromEntries(Object.entries(d.drumClips).map(([t, l]) => [t, removeClips(l, from, to, map, ctx.newId)]));
  if (d.midiClips) d.midiClips = Object.fromEntries(Object.entries(d.midiClips).map(([t, l]) => [t, removeClips(l, from, to, map, ctx.newId)]));
  if (d.tracks) d.tracks = d.tracks.map((t) => (t.automation ? { ...t, automation: mapAutomation(t.automation, (p) => removePoints(p, from, to)) } : t));
  if (d.mix?.masterAutomation) d.mix = { ...d.mix, masterAutomation: mapAutomation(d.mix.masterAutomation, (p) => removePoints(p, from, to)) };
  if (map.tempos.length || from <= 0) {
    const bpm = bpmAfterRemove(map, from, to);
    d.tempos = removeTempos(map, from, to);
    if (bpm !== map.bpm) d.bpm = Math.round(bpm * 1000) / 1000;
  }
  if (map.meters.length) d.meters = removeMeters(map, from, to);
  removeBars(d, from, to);
  if (d.notes) d.notes = d.notes.map((x) => ({ ...x, doc: mapNoteDoc(x.doc, (p) => mapRemove(p, from, to)) }));
  if (d.markers?.length) d.markers = mapMarkers(d.markers, (p) => mapRemove(p, from, to));
  if (d.loop) d.loop = rangeAfterRemove(d.loop, from, to);
  if (d.video) {
    const vb = map.bar(d.video.start);
    const nb = mapRemove(vb, from, to);
    if (nb !== vb) d.video = { ...d.video, start: timeMap(d).sec(nb) };
  }
}

/** Het bereik in hele maten bij een selectie of cursor: afgerond, minstens één maat. */
export function wholeBars(from: number, to: number): { from: number; to: number } {
  const a = Math.max(0, Math.round(from));
  return { from: a, to: Math.max(a + 1, Math.round(to)) };
}

// ---------------------------------------------------------------- Shuffle: markeringen mee (lijst punt 6)
//
// De bewerkstand Shuffle (editMode.ts) schuift regions en blokken al. Deze twee doen de rest, op dezelfde plekken:
// de automation van de betrokken sporen, en met Shuffle op alle sporen ook de master-automation, tempo, notities met
// een plek, markers, de video en de oude lus. Delen (markers met akkoorden) en maatsoorten liggen in hele maten: die gaan alleen
// mee als het stuk tijd uit hele maten bestaat. Plekken mogen hier een deel van een maat zijn.

const whole = (x: number) => Math.abs(x - Math.round(x)) < 1e-6;

function marksInsert(d: SongData, at: number, n: number, all: boolean, tracks: readonly string[]): void {
  if (n <= 1e-9) return;
  const on = new Set(tracks);
  if (d.tracks) d.tracks = d.tracks.map((t) => ((all || on.has(t.id)) && t.automation ? { ...t, automation: mapAutomation(t.automation, (p) => insertPoints(p, at, n)) } : t));
  if (!all) return;
  const map = timeMap(d);
  if (d.mix?.masterAutomation) d.mix = { ...d.mix, masterAutomation: mapAutomation(d.mix.masterAutomation, (p) => insertPoints(p, at, n)) };
  if (map.tempos.length) d.tempos = insertTempos(map, at, n);
  if (whole(at) && whole(n)) {
    if (map.meters.length) d.meters = insertMeters(map, Math.round(at), Math.round(n));
    insertBars(d, Math.round(at), Math.round(n));
  }
  if (d.notes) d.notes = d.notes.map((x) => ({ ...x, doc: mapNoteDoc(x.doc, (p) => mapInsert(p, at, n, true)) }));
  if (d.markers?.length) d.markers = mapMarkers(d.markers, (p) => mapInsert(p, at, n, true));
  if (d.loop) d.loop = rangeAfterInsert(d.loop, at, n);
  if (d.video) {
    const vb = map.bar(d.video.start);
    const nb = mapInsert(vb, at, n);
    if (nb !== vb) d.video = { ...d.video, start: timeMap(d).sec(nb) };
  }
}

function marksRemove(d: SongData, from: number, to: number, all: boolean, tracks: readonly string[]): void {
  from = Math.max(0, from);
  if (to - from <= 1e-9) return;
  const on = new Set(tracks);
  if (d.tracks) d.tracks = d.tracks.map((t) => ((all || on.has(t.id)) && t.automation ? { ...t, automation: mapAutomation(t.automation, (p) => removePoints(p, from, to)) } : t));
  if (!all) return;
  const map = timeMap(d);
  if (d.mix?.masterAutomation) d.mix = { ...d.mix, masterAutomation: mapAutomation(d.mix.masterAutomation, (p) => removePoints(p, from, to)) };
  if (map.tempos.length || from <= 0) {
    const bpm = bpmAfterRemove(map, from, to);
    d.tempos = removeTempos(map, from, to);
    if (bpm !== map.bpm) d.bpm = Math.round(bpm * 1000) / 1000;
  }
  if (whole(from) && whole(to)) {
    if (map.meters.length) d.meters = removeMeters(map, Math.round(from), Math.round(to));
    removeBars(d, Math.round(from), Math.round(to));
  }
  if (d.notes) d.notes = d.notes.map((x) => ({ ...x, doc: mapNoteDoc(x.doc, (p) => mapRemove(p, from, to)) }));
  if (d.markers?.length) d.markers = mapMarkers(d.markers, (p) => mapRemove(p, from, to));
  if (d.loop) d.loop = rangeAfterRemove(d.loop, from, to);
  if (d.video) {
    const vb = map.bar(d.video.start);
    const nb = mapRemove(vb, from, to);
    if (nb !== vb) d.video = { ...d.video, start: timeMap(d).sec(nb) };
  }
}

/** Shuffle schoof alles op of na `from` `delta` maten op: de markeringen ook (later: tijd erbij, eerder: tijd eraf). */
export function rippleMarksShift(d: SongData, from: number, delta: number, all: boolean, tracks: readonly string[]): void {
  if (delta > 0) marksInsert(d, from, delta, all, tracks);
  else if (delta < 0) marksRemove(d, from + delta, from, all, tracks);
}

/** Shuffle sloot gaten: de markeringen ook, de laatste gap eerst (zodat de eerdere plekken kloppen). */
export function rippleMarksClose(d: SongData, gaps: { from: number; to: number }[], all: boolean, tracks: readonly string[]): void {
  const sorted = [...gaps].filter((g) => g.to > g.from + 1e-9).sort((a, b) => a.from - b.from);
  const merged: { from: number; to: number }[] = [];
  for (const g of sorted) {
    const last = merged[merged.length - 1];
    if (last && g.from <= last.to + 1e-9) last.to = Math.max(last.to, g.to);
    else merged.push({ ...g });
  }
  for (const g of merged.reverse()) marksRemove(d, g.from, g.to, all, tracks);
}
