// Arranger-spoor (docs/arranger.md), zoals Studio One en Logic: een deel (`SongData.sections`) met alles erin verplaatsen,
// kopiëren of weghalen. Bouwt op timeEdit.ts (lege tijd maken en tijd weghalen) en de stukjes van razor.ts (lijnen).
// Geen React: nagerekend in scripts/verify-arranger.ts.

import type { AutoPoint, Automation } from "./automation";
import type { ClipBase } from "./drums";
import { cropClip, cropRegion, placeClip } from "./rangeEdit";
import { cropPoints, pastePoints } from "./razor";
import { place, type Region, type RegionTime } from "./regions";
import type { Section, SongData } from "./song";
import { cleanMeters, cleanTempos, timeMap, type MeterPoint, type TempoPoint } from "./tempoMap";
import { insertTime, removeTime, type TimeEditCtx } from "./timeEdit";
import { freeNumber, sortMarkers, type Marker } from "./markers";

/** Waar elk deel begint en hoe lang het is, in maten. */
export function sectionSpans(d: SongData): { from: number; to: number }[] {
  let at = 0;
  return d.sections.map((s) => {
    const from = at;
    at += s.bars.length;
    return { from, to: at };
  });
}

/** Alles in maat `a` tot `b`, met plekken vanaf 0. */
export interface TimeSlice {
  len: number;
  regions: Record<string, Region[]>;
  drumClips: Record<string, ClipBase[]>;
  midiClips: Record<string, ClipBase[]>;
  automation: Record<string, Automation>;
  master?: Automation;
  /** Het tempo op het begin en de punten erin. */
  bpm: number;
  tempos: TempoPoint[];
  /** De maatsoort op het begin en de wisselingen erin. */
  meter: { num: number; den: number };
  meters: MeterPoint[];
  /** Notitieblokken met een plek erin: welke notitie, welk blok, waar (vanaf het begin). */
  anchors: { note: string; block: number; at: number }[];
  /** Markers erin (markers.ts), met hun plek vanaf het begin. */
  markers: Marker[];
}

const EPS = 1e-9;

function cropLanes(a: Automation | undefined, from: number, to: number): Automation | undefined {
  if (!a) return undefined;
  const out: Automation = {};
  for (const [k, pts] of Object.entries(a)) if (pts.length) out[k] = cropPoints(pts, from, to);
  return Object.keys(out).length ? out : undefined;
}

export function sliceOf(d: SongData, a: number, b: number, rt: RegionTime): TimeSlice {
  const map = timeMap(d);
  const back = <X extends { start: number }>(x: X) => ({ ...x, start: x.start - a });
  const per = <X extends { start: number }>(src: Record<string, X[]> | undefined, crop: (x: X) => X | null) =>
    Object.fromEntries(Object.entries(src ?? {}).map(([t, l]) => [t, l.map(crop).filter((x): x is X => !!x).map(back)]).filter(([, l]) => (l as X[]).length));
  const automation: Record<string, Automation> = {};
  for (const t of d.tracks ?? []) {
    const c = cropLanes(t.automation, a, b);
    if (c) automation[t.id] = c;
  }
  const anchors: TimeSlice["anchors"] = [];
  for (const n of d.notes ?? []) {
    (n.doc.content ?? []).forEach((blk, i) => {
      const at = blk.attrs?.at;
      if (typeof at === "number" && at >= a - EPS && at < b - EPS) anchors.push({ note: n.id, block: i, at: at - a });
    });
  }
  return {
    len: b - a,
    regions: per(d.regions, (r) => cropRegion(r, a, b, rt)),
    drumClips: per(d.drumClips, (c) => cropClip(c, a, b, map)),
    midiClips: per(d.midiClips, (c) => cropClip(c, a, b, map)),
    automation,
    master: cropLanes(d.mix?.masterAutomation, a, b),
    bpm: map.bpmAt(a),
    tempos: map.tempos.filter((p) => p.bar > a + EPS && p.bar < b - EPS).map((p) => ({ ...p, bar: p.bar - a })),
    meter: map.meterAt(a),
    meters: map.meters.filter((m) => m.bar > a && m.bar < b).map((m) => ({ ...m, bar: m.bar - a })),
    anchors,
    markers: (d.markers ?? []).filter((m) => m.at >= a - EPS && m.at < b - EPS).map((m) => ({ ...m, at: m.at - a })),
  };
}

function pasteLanes(base: Automation | undefined, add: Automation, at: number): Automation {
  const out: Automation = { ...(base ?? {}) };
  for (const [k, pts] of Object.entries(add)) out[k] = pastePoints(out[k], pts as AutoPoint[], at);
  return out;
}

/**
 * Een stuk neerleggen op maat `at`, in lege tijd die er al is (insertTime). Het tempo en de maatsoort van het stuk
 * gelden erin, daarna weer wat er na de lege tijd gold. `copy`: alles een nieuwe id; anders blijft de id, behalve als
 * die er al is (het andere deel van een stuk dat over de rand van het deel hing).
 */
export function pasteSlice(d: SongData, s: TimeSlice, at: number, rt: RegionTime, newId: () => string, copy = false): void {
  const map = timeMap(d);
  const end = at + s.len;
  const shift = (have: readonly { id: string }[]) => <X extends { start: number; id: string }>(x: X) => ({ ...x, id: copy || have.some((y) => y.id === x.id) ? newId() : x.id, start: x.start + at });
  for (const [t, l] of Object.entries(s.regions)) {
    const have = d.regions?.[t] ?? [];
    d.regions = { ...(d.regions ?? {}), [t]: l.map(shift(have)).reduce((acc, r) => place(acc, r, rt), have) };
  }
  for (const k of ["drumClips", "midiClips"] as const) {
    for (const [t, l] of Object.entries(s[k])) {
      const have = (d[k]?.[t] ?? []) as ClipBase[];
      d[k] = { ...(d[k] ?? {}), [t]: l.map(shift(have)).reduce((acc, c) => placeClip(acc, c, map), have) } as never;
    }
  }
  if (d.tracks) d.tracks = d.tracks.map((t) => (s.automation[t.id] ? { ...t, automation: pasteLanes(t.automation, s.automation[t.id], at) } : t));
  if (s.master) d.mix = { ...(d.mix ?? {}), masterAutomation: pasteLanes(d.mix?.masterAutomation, s.master, at) };
  // Tempo: het begin van het stuk, de punten erin, en daarna weer wat er na de lege tijd gold.
  const after = map.bpmAt(end);
  const keep = map.tempos.filter((p) => p.bar < at - EPS || p.bar > end + EPS);
  const tempos: TempoPoint[] = [...keep, ...s.tempos.map((p) => ({ ...p, bar: p.bar + at }))];
  if (at > EPS) tempos.push({ bar: at, bpm: s.bpm });
  else d.bpm = s.bpm;
  if (!keep.some((p) => Math.abs(p.bar - end) < EPS)) tempos.push({ bar: end, bpm: after });
  d.tempos = dropSameTempo(cleanTempos(tempos), d.bpm ?? map.bpm);
  // Maatsoort, net zo (hele maten).
  const mAfter = map.meterAt(end);
  const mKeep = map.meters.filter((m) => m.bar < at || m.bar > end);
  const meters: MeterPoint[] = [...mKeep, ...s.meters.map((m) => ({ ...m, bar: m.bar + at })), { bar: at, ...s.meter }];
  if (!mKeep.some((m) => m.bar === end)) meters.push({ bar: end, ...mAfter });
  d.meters = dropSameMeter(cleanMeters(meters));
  // Markers gaan mee: verplaatst houden ze id en nummer, een kopie krijgt een nieuw id en het eerste vrije nummer.
  if (s.markers?.length) {
    let list = [...(d.markers ?? [])];
    for (const m of s.markers) {
      if (!copy && list.some((x) => x.id === m.id)) list = list.map((x) => (x.id === m.id ? { ...x, at: m.at + at } : x));
      else list.push({ ...m, id: newId(), num: freeNumber(list), at: m.at + at });
    }
    d.markers = sortMarkers(list);
  }
  // Notitieblokken met een plek gaan mee.
  if (s.anchors.length && d.notes) {
    d.notes = d.notes.map((n) => {
      const mine = s.anchors.filter((x) => x.note === n.id);
      if (!mine.length || !n.doc.content) return n;
      const content = n.doc.content.map((blk, i) => {
        const x = mine.find((m) => m.block === i);
        return x ? { ...blk, attrs: { ...blk.attrs, at: x.at + at } } : blk;
      });
      return { ...n, doc: { ...n.doc, content } };
    });
  }
}

/** Punten die niets veranderen (zelfde tempo als ervoor, geen ramp) weg. */
function dropSameTempo(list: TempoPoint[], start: number): TempoPoint[] {
  const out: TempoPoint[] = [];
  let cur = start;
  for (const p of list) {
    if (!p.ramp && Math.abs(p.bpm - cur) < 1e-9) continue;
    out.push(p);
    cur = p.bpm;
  }
  return out;
}
function dropSameMeter(list: MeterPoint[]): MeterPoint[] {
  const out: MeterPoint[] = [];
  let cur = { num: 4, den: 4 };
  for (const m of list) {
    if (m.num === cur.num && m.den === cur.den) continue;
    out.push(m);
    cur = m;
  }
  return out;
}

/**
 * Deel `from` naar de plek vóór deel `to` (indexen in de lijst van nu; `to` = aantal delen is achteraan), met alles erin.
 * `copy`: het origineel blijft en de kopie krijgt nieuwe id's. Geeft de index waar het deel nu staat, of null.
 */
export function moveSection(d: SongData, from: number, to: number, copy: boolean, rtOf: (d: SongData) => RegionTime, newId: () => string, newSectionId: () => string): number | null {
  const spans = sectionSpans(d);
  const span = spans[from];
  const sec = d.sections[from];
  if (!span || !sec || to < 0 || to > d.sections.length) return null;
  if (!copy && (to === from || to === from + 1)) return from;
  // Region-tijd steeds van het stuk zoals het nu is (weghalen bovenaan kan het tempo van maat 0 veranderen).
  const ctx = (): TimeEditCtx => ({ rt: rtOf(d), newId });
  const slice = sliceOf(d, span.from, span.to, rtOf(d));
  const len = span.to - span.from;
  // Altijd een kopie van het deel zelf: removeTime haalt de maten uit het origineel.
  const section: Section = { ...structuredClone(sec), ...(copy ? { id: newSectionId() } : {}) };
  let at = to;
  if (!copy) {
    removeTime(d, span.from, span.to, ctx());
    if (to > from) at = to - 1;
  }
  // Waar de nieuwe plek begint, in de delen van nu.
  const dest = d.sections.slice(0, at).reduce((n, s) => n + s.bars.length, 0);
  insertTime(d, dest, len, ctx(), { bars: false });
  d.sections.splice(at, 0, section);
  pasteSlice(d, slice, dest, rtOf(d), newId, copy);
  return at;
}

/** Deel `i` weg met alles erin; wat erna komt sluit aan. Het laatste deel blijft (dan alleen leeg). */
export function deleteSection(d: SongData, i: number, ctx: TimeEditCtx): void {
  const span = sectionSpans(d)[i];
  if (!span) return;
  removeTime(d, span.from, span.to, ctx);
}

/** De volgende vrije naam: Section A, B, ... (zoals een nieuw project begint), anders "Section n". */
export function nextSectionName(d: SongData): string {
  const have = new Set(d.sections.map((s) => s.name));
  for (let i = 0; i < 26; i++) {
    const n = `Section ${String.fromCharCode(65 + i)}`;
    if (!have.has(n)) return n;
  }
  return `Section ${d.sections.length + 1}`;
}

/** Het deel waarin maat `bar` valt in tweeën op die maat (hele maten; op een grens of buiten het stuk: niets). */
export function splitSection(d: SongData, bar: number, newId: () => string): number | null {
  const at = Math.round(bar);
  const spans = sectionSpans(d);
  const i = spans.findIndex((s) => at > s.from && at < s.to);
  if (i < 0) return null;
  const sec = d.sections[i];
  const tail = sec.bars.splice(at - spans[i].from);
  const fresh: Section = { id: newId(), name: nextSectionName(d), bars: tail, ...(sec.key ? { key: sec.key } : {}) };
  d.sections.splice(i + 1, 0, fresh);
  return i + 1;
}
