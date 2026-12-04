// Tab voor gitaar en bas (stap 3 van docs/notatie.md): op welke snaar en fret een noot ligt. Geen React; de controles
// staan met de hand nagerekend in scripts/verify-tab.ts.
//
// Snaar 1 is de hoogste (zoals gitaristen tellen), de fret telt vanaf de capo. Een noot kan zelf een plek hebben
// (`Note.tab`); klopt die niet meer bij de toonhoogte, dan telt hij niet. De rest rekent `assignTab` uit: per akkoord
// een snaar per toon binnen vijf frets (open snaren tellen niet mee), en over de hele lijn zo weinig mogelijk
// verschuiven van de hand, met een kleine voorkeur voor lage frets en open snaren (kortste pad, zoals Guitar Pro).

import { noteToMidi, tuningById, TUNINGS } from "../tunings";
import type { StaffKind } from "./layout";

export interface TabPos {
  /** Snaar, 1 is de hoogste. */
  s: number;
  /** Fret vanaf de capo (0 is open of de capo). */
  f: number;
}

export const MAX_FRET = 24;
/** Grootste afstand tussen twee frets in één greep (open snaren niet meegeteld). */
export const MAX_SPAN = 4;

/** De toonhoogtes van de snaren, snaar 1 eerst. Een stemming staat in tunings.ts van snaar 6 (of 4) naar snaar 1. */
export function stringPitches(tuning: string): number[] {
  return tuningById(tuning).strings.map((n) => noteToMidi(n) ?? 0).reverse();
}

/** De stemming bij een balk: basgitaar standaard vier snaren, anders gitaar. */
export function defaultTuning(staff: string | undefined): string {
  return staff === "bassGuitar" ? "bass4" : "standard";
}

export const TAB_TUNINGS = TUNINGS.map((t) => t.id);

/** Alle plekken voor een toonhoogte, van snaar 1 naar de laagste. */
export function positions(pitch: number, strings: number[], capo = 0): TabPos[] {
  const out: TabPos[] = [];
  strings.forEach((open, i) => {
    const f = pitch - open - capo;
    if (f >= 0 && f <= MAX_FRET - capo) out.push({ s: i + 1, f });
  });
  return out;
}

export interface TabNote {
  id: string;
  start: number;
  pitch: number;
  tab?: TabPos;
}

const valid = (n: TabNote, strings: number[], capo: number) =>
  !!n.tab && n.tab.s >= 1 && n.tab.s <= strings.length && strings[n.tab.s - 1] + capo + n.tab.f === n.pitch && n.tab.f >= 0;

/** Een greep: per toon een plek of null (past niet). */
type Grip = (TabPos | null)[];

/** Alle grepen voor een akkoord: elke toon een andere snaar, binnen `MAX_SPAN`, tonen zonder plek als laatste redmiddel. */
function grips(chord: TabNote[], strings: number[], capo: number): Grip[] {
  const opts = chord.map((n) => (valid(n, strings, capo) ? [n.tab!] : positions(n.pitch, strings, capo)));
  const out: Grip[] = [];
  const cur: Grip = [];
  let best = Infinity;
  const walk = (i: number, used: number, lo: number, hi: number, miss: number) => {
    if (out.length > 400) return;
    if (i === chord.length) {
      if (miss > best) return;
      best = Math.min(best, miss);
      out.push([...cur]);
      return;
    }
    for (const p of opts[i]) {
      if (used & (1 << p.s)) continue;
      const nlo = p.f > 0 ? Math.min(lo, p.f) : lo;
      const nhi = p.f > 0 ? Math.max(hi, p.f) : hi;
      if (nhi - nlo > MAX_SPAN) continue;
      cur.push(p);
      walk(i + 1, used | (1 << p.s), nlo, nhi, miss);
      cur.pop();
    }
    // Zonder plek alleen als er niets anders kan (telt zwaar).
    if (!opts[i].length || out.length === 0) {
      cur.push(null);
      walk(i + 1, used, lo, hi, miss + 1);
      cur.pop();
    }
  };
  walk(0, 0, Infinity, -Infinity, 0);
  const fewest = Math.min(...out.map((g) => g.filter((x) => !x).length));
  return out.filter((g) => g.filter((x) => !x).length === fewest);
}

/** Wat een greep kost op zichzelf, en de positie van de hand (laagste fret die gedrukt wordt; alleen open: null). */
function gripCost(g: Grip): { cost: number; pos: number | null } {
  const fr = g.filter((p): p is TabPos => !!p && p.f > 0).map((p) => p.f);
  const miss = g.filter((p) => !p).length;
  if (!fr.length) return { cost: miss * 100, pos: null };
  const lo = Math.min(...fr);
  const hi = Math.max(...fr);
  return { cost: miss * 100 + 0.1 * fr.reduce((a, b) => a + b, 0) + 0.3 * (hi - lo), pos: lo };
}

/** Per noot een plek (of geen, als hij niet op deze snaren past). Noten met hetzelfde begin zijn een akkoord. */
export function assignTab(notes: TabNote[], strings: number[], capo = 0): Map<string, TabPos | null> {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const chords: TabNote[][] = [];
  for (const n of sorted) {
    const last = chords[chords.length - 1];
    if (last && Math.abs(last[0].start - n.start) < 1e-6) last.push(n);
    else chords.push([n]);
  }
  // Kortste pad: per greep de goedkoopste weg erheen, met de positie van de hand als toestand.
  type Step = { g: Grip; cost: number; pos: number; back: number };
  let prev: Step[] = [{ g: [], cost: 0, pos: 0, back: -1 }];
  const table: Step[][] = [];
  for (const chord of chords) {
    const cur: Step[] = grips(chord, strings, capo).map((g) => {
      const own = gripCost(g);
      let best: Step = { g, cost: Infinity, pos: 0, back: -1 };
      prev.forEach((p, i) => {
        const pos = own.pos ?? p.pos;
        const c = p.cost + own.cost + Math.abs(pos - p.pos);
        if (c < best.cost) best = { g, cost: c, pos, back: i };
      });
      return best;
    });
    table.push(cur);
    prev = cur;
  }
  const out = new Map<string, TabPos | null>();
  let k = prev.reduce((b, s, i) => (s.cost < prev[b].cost ? i : b), 0);
  for (let c = chords.length - 1; c >= 0; c--) {
    const st = table[c][k];
    chords[c].forEach((n, i) => out.set(n.id, st.g[i] ?? null));
    k = st.back;
  }
  return out;
}

/** Een noot naar de volgende snaar met hetzelfde geluid (`dir` 1 is een lagere snaar, -1 een hogere); null als die er niet is. */
export function otherString(pitch: number, cur: TabPos, dir: 1 | -1, strings: number[], capo = 0): TabPos | null {
  const opts = positions(pitch, strings, capo);
  const next = dir > 0 ? opts.find((p) => p.s > cur.s) : [...opts].reverse().find((p) => p.s < cur.s);
  return next ?? null;
}

/** De balk die getekend wordt: de eigen keuze, of met tab en Auto de sleutel van het instrument (zoals Guitar Pro). */
export function effectiveStaff(score: { staff?: StaffKind; tab?: string; tuning?: string } | undefined): StaffKind | undefined {
  if (score?.staff || !score?.tab) return score?.staff;
  const inst = tuningById(score.tuning ?? defaultTuning(score.staff)).instrument;
  return inst === "bass" ? "bassGuitar" : inst === "guitar" ? "guitar" : "treble";
}
