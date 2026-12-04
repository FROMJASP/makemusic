// Ritme voor de notatie (stap 2 van docs/notatie.md): van gespeelde noten naar leesbare noten en rusten per maat,
// zoals Display Quantize in Cubase en Logic. De noten zelf veranderen nooit; dit is alleen hoe ze er staan. Geen
// React; de controles staan met de hand uitgeschreven in scripts/verify-notation.ts.
//
// Alles in kwartnoten. Een maat is `{ start, len, num, den }` (begin vanaf het begin van het blok). De regels:
// - begin en eind naar het raster `q`; met `tuplets` per tel een triool als drie gelijke stukken beter passen;
// - noten met hetzelfde begin zijn een akkoord; `noOverlap` laat een akkoord stoppen waar het volgende begint,
//   `clean` maakt een gaatje van hooguit één rasterstap dicht;
// - een noot over een maatstreep krijgt een boog; binnen de maat mag een waarde als hij binnen één tel past, of op
//   een tel begint en uitlijnt met zijn eigen waarde (in 4/4 niet over het midden behalve vanaf tel 1, in 3/4 een
//   halve op tel 2); anders splitsen op de belangrijkste grens erin (midden, tel, halve tel, raster);
// - rusten net zo, maar over meer tellen nooit met een punt; een lege maat is één hele rust;
// - waardestrepen per tel (in 6/8 per drie achtsten) voor achtsten en korter, zonder rust ertussen.

export interface ScoreNote {
  id: string;
  pitch: number;
  /** Kwartnoten vanaf het begin van het blok. */
  start: number;
  length: number;
}

export interface ScoreBar {
  /** Begin in kwartnoten vanaf het begin van het blok. */
  start: number;
  /** Lengte in kwartnoten. */
  len: number;
  num: number;
  den: number;
}

export interface ScoreSettings {
  /** Kleinste waarde in kwartnoten: 1 (kwart) tot 0.125 (32ste). */
  q: number;
  /** Triolen herkennen. */
  tuplets: boolean;
  /** Gaatjes van hooguit één rasterstap dichtmaken. */
  clean: boolean;
  /** Een akkoord stopt waar het volgende begint (één stem). */
  noOverlap: boolean;
}

export const DEFAULT_SCORE: ScoreSettings = { q: 0.25, tuplets: true, clean: true, noOverlap: true };

export interface BarEvent {
  /** Kwartnoten vanaf het begin van de maat (echte plek). */
  at: number;
  /** Geschreven waarde in kwartnoten (een triool-achtste is 0.5). */
  dur: number;
  /** Echte lengte in kwartnoten. */
  len: number;
  /** De noten (laag naar hoog); leeg is een rust. */
  ids: string[];
  pitches: number[];
  /** Boog naar de volgende gebeurtenis (dezelfde noten). */
  tie: boolean;
  /** Triool: de tel in de maat waartoe hij hoort. */
  tuplet?: number;
  /** Waardestreep-groep in deze maat. */
  beam?: number;
  /** Rust van een hele lege maat. */
  bar?: boolean;
}

const EPS = 1e-6;
/** Geschreven waarden die we kennen (hele tot 32ste, met en zonder punt). */
const VALUES = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 0.25, 0.1875, 0.125];
const isValue = (d: number) => VALUES.some((v) => Math.abs(v - d) < EPS);
const isDotted = (d: number) => [3, 1.5, 0.75, 0.375, 0.1875].some((v) => Math.abs(v - d) < EPS);
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
const modOk = (x: number, m: number) => {
  const r = x / m;
  return Math.abs(r - Math.round(r)) < EPS;
};

/** 6/8, 9/8, 12/8: tellen van drie achtsten. */
const compound = (b: ScoreBar) => b.den === 8 && b.num % 3 === 0 && b.num > 3;
const beatLen = (b: ScoreBar) => (compound(b) ? 1.5 : 4 / b.den);

function barAt(bars: ScoreBar[], x: number): ScoreBar | undefined {
  for (const b of bars) if (x >= b.start - EPS && x < b.start + b.len - EPS) return b;
  return undefined;
}

/** Per tel (sleutel: begin in kwartnoten) of hij als triool staat. */
function tripletBeats(notes: ScoreNote[], bars: ScoreBar[], set: ScoreSettings): Set<number> {
  const out = new Set<number>();
  if (!set.tuplets) return out;
  const byBeat = new Map<number, number[]>();
  for (const n of notes) {
    const b = barAt(bars, n.start);
    if (!b || compound(b)) continue;
    const L = beatLen(b);
    const k = b.start + Math.floor((n.start - b.start + EPS) / L) * L;
    (byBeat.get(k) ?? byBeat.set(k, []).get(k)!).push(n.start, n.start + n.length);
  }
  for (const [k, xs] of byBeat) {
    const b = barAt(bars, k)!;
    const L = beatLen(b);
    const t = L / 3;
    let bin = 0;
    let tri = 0;
    let off = false;
    for (const x of xs) {
      if (x > k + L + EPS) continue;
      const rel = x - k;
      const eb = Math.abs(rel - Math.round(rel / set.q) * set.q);
      bin += eb;
      tri += Math.abs(rel - Math.round(rel / t) * t);
      if (eb > 1e-3) off = true;
    }
    if (off && tri + EPS < bin * 0.5) out.add(k);
  }
  return out;
}

export function barEvents(notes: ScoreNote[], bars: ScoreBar[], set: ScoreSettings = DEFAULT_SCORE): BarEvent[][] {
  if (!bars.length) return [];
  const trip = tripletBeats(notes, bars, set);
  const beatOf = (x: number) => {
    const b = barAt(bars, x) ?? (x < bars[0].start ? bars[0] : bars[bars.length - 1]);
    const L = beatLen(b);
    return { b, L, k: b.start + Math.floor((x - b.start + EPS) / L) * L };
  };
  const snap = (x: number, end: boolean) => {
    const { L, k } = beatOf(end ? x - EPS : x);
    const g = trip.has(k) ? L / 3 : set.q;
    return k + Math.round((x - k) / g) * g;
  };
  const stepAt = (x: number) => {
    const { L, k } = beatOf(x);
    return trip.has(k) ? L / 3 : set.q;
  };

  // 1. kwantiseren en akkoorden
  const total = bars[bars.length - 1].start + bars[bars.length - 1].len;
  const chords: { s: number; e: number; ids: string[]; pitches: number[] }[] = [];
  const q = [...notes]
    .map((n) => {
      const s = snap(n.start, false);
      let e = snap(n.start + n.length, true);
      if (e <= s + EPS) e = s + stepAt(s);
      return { ...n, s, e };
    })
    .filter((n) => n.s < total - EPS)
    .sort((a, b) => a.s - b.s || a.pitch - b.pitch);
  for (const n of q) {
    const last = chords[chords.length - 1];
    if (last && near(last.s, n.s)) {
      last.e = Math.max(last.e, n.e);
      last.ids.push(n.id);
      last.pitches.push(n.pitch);
    } else chords.push({ s: n.s, e: n.e, ids: [n.id], pitches: [n.pitch] });
  }
  for (let i = 0; i < chords.length; i++) {
    const c = chords[i];
    const nx = chords[i + 1];
    if (nx && set.noOverlap && c.e > nx.s) c.e = nx.s;
    if (nx && set.clean && nx.s > c.e + EPS && nx.s - c.e <= stepAt(c.e) + EPS) c.e = nx.s;
    c.e = Math.min(c.e, total);
  }

  // 2. per maat: stukken (akkoord of rust), dan splitsen
  return bars.map((bar) => {
    const end = bar.start + bar.len;
    const inBar = chords.filter((c) => c.s < end - EPS && c.e > bar.start + EPS);
    if (!inBar.length) return [{ at: 0, dur: bar.len, len: bar.len, ids: [], pitches: [], tie: false, bar: true }];
    const segs: { s: number; e: number; ids: string[]; pitches: number[]; tieOut: boolean }[] = [];
    let pos = bar.start;
    for (const c of inBar) {
      const s = Math.max(c.s, bar.start);
      if (s > pos + EPS) segs.push({ s: pos, e: s, ids: [], pitches: [], tieOut: false });
      const e = Math.min(c.e, end);
      segs.push({ s, e, ids: c.ids, pitches: c.pitches, tieOut: c.e > end + EPS });
      pos = Math.max(pos, e);
    }
    if (end > pos + EPS) segs.push({ s: pos, e: end, ids: [], pitches: [], tieOut: false });

    const out: BarEvent[] = [];
    for (const g of segs) {
      const parts = split(g.s - bar.start, g.e - bar.start, bar, g.ids.length === 0, (x) => trip.has(bar.start + x));
      parts.forEach((p, i) => {
        const L = beatLen(bar);
        const k = Math.floor((p.s + EPS) / L) * L;
        const t = trip.has(bar.start + k) && !(near(p.s, k) && near(p.e - p.s, L));
        out.push({
          at: p.s,
          dur: Math.round((t ? (p.e - p.s) * 1.5 : p.e - p.s) * 1e6) / 1e6,
          len: p.e - p.s,
          ids: g.ids,
          pitches: g.pitches,
          tie: g.ids.length > 0 && (i < parts.length - 1 || g.tieOut),
          ...(t ? { tuplet: Math.round(k / L) } : {}),
        });
      });
    }
    beam(out, bar);
    return out;
  });
}

/** Splits [s, e) (kwartnoten in de maat) in schrijfbare waarden. */
function split(s: number, e: number, bar: ScoreBar, rest: boolean, isTrip: (beatStart: number) => boolean): { s: number; e: number }[] {
  if (e - s < EPS) return [];
  const L = beatLen(bar);
  const bs = Math.floor((s + EPS) / L) * L;
  const trip = isTrip(bs);
  if (allowed(s, e, bar, rest, trip)) return [{ s, e }];
  const at = boundary(s, e, bar, trip);
  if (at === null) return [{ s, e }];
  return [...split(s, at, bar, rest, isTrip), ...split(at, e, bar, rest, isTrip)];
}

function allowed(s: number, e: number, bar: ScoreBar, rest: boolean, trip: boolean): boolean {
  const d = e - s;
  const L = beatLen(bar);
  const bs = Math.floor((s + EPS) / L) * L;
  const inBeat = e <= bs + L + EPS;
  if (trip) {
    // In een triool: één of twee triooldelen, binnen de tel; de hele tel is een gewone waarde.
    if (!inBeat) return false;
    const t = L / 3;
    return near(d, t) || near(d, 2 * t) || (near(d, L) && near(s, bs) && isValue(d));
  }
  if (!isValue(d)) return false;
  if (inBeat) return true;
  // Over meer tellen: op een tel beginnen.
  if (!modOk(s, L)) return false;
  const beats = Math.round(bar.len / L);
  const mid = bar.len / 2;
  if (beats >= 4 && beats % 2 === 0 && s < mid - EPS && e > mid + EPS && !near(s, 0)) return false;
  if (isDotted(d)) {
    if (rest && !compound(bar)) return false;
    return compound(bar) ? modOk(s, L) : modOk(s, (d * 2) / 3);
  }
  return modOk(s, d) || near(e, bar.len);
}

/** De belangrijkste grens binnen (s, e): midden van de maat, tel, deel van een tel, raster. */
function boundary(s: number, e: number, bar: ScoreBar, trip: boolean): number | null {
  const L = beatLen(bar);
  const beats = Math.round(bar.len / L);
  const cands: number[][] = [];
  if (beats >= 4 && beats % 2 === 0) cands.push([bar.len / 2]);
  cands.push(Array.from({ length: beats }, (_, i) => i * L));
  const sub = trip ? L / 3 : compound(bar) ? L / 3 : L / 2;
  for (let step = sub; step >= 1 / 64; step /= 2) cands.push(Array.from({ length: Math.round(bar.len / step) }, (_, i) => i * step));
  for (const level of cands) {
    const hit = level.find((x) => x > s + EPS && x < e - EPS);
    if (hit !== undefined) return hit;
  }
  return null;
}

/** Waardestrepen: per tel de noten van een achtste of korter, zonder rust ertussen, in groepen van twee of meer. */
function beam(events: BarEvent[], bar: ScoreBar) {
  const L = beatLen(bar);
  let id = 0;
  let group: BarEvent[] = [];
  let groupBeat = -1;
  const close = () => {
    if (group.length >= 2) {
      for (const e of group) e.beam = id;
      id++;
    }
    group = [];
  };
  for (const e of events) {
    const k = Math.floor((e.at + EPS) / L);
    if (k !== groupBeat) {
      close();
      groupBeat = k;
    }
    if (!e.ids.length || e.dur > 0.75 + EPS) {
      close();
      continue;
    }
    group.push(e);
  }
  close();
}
