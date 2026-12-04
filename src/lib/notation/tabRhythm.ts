// Ritme onder de tab (stap 5 van docs/notatie.md, "Tab only"): per stuk een steeltje omlaag onder de onderste snaar,
// waardestrepen en vlaggetjes, punten, rusten en triolen, zoals Guitar Pro. Een hele noot heeft geen steeltje, een
// halve een kort. Het vervolg van een boog houdt zijn steeltje (het ritme moet leesbaar blijven), maar geen getal.
// Geen React; ScoreEditor.tsx tekent het, de controles staan met de hand uitgeschreven in scripts/verify-tab.ts.

import type { BarEvent } from "./rhythm";

const EPS = 1e-6;
const DOTTED = [3, 1.5, 0.75, 0.375, 0.1875];
export const isDottedValue = (d: number) => DOTTED.some((v) => Math.abs(v - d) < EPS);
/** De waarde zonder punt. */
export const baseValue = (d: number) => (isDottedValue(d) ? (d * 2) / 3 : d);
/** Aantal waardestrepen of vlaggetjes: achtste 1, zestiende 2, 32ste 3. */
export function beamLevels(d: number): number {
  const b = baseValue(d);
  return b <= 0.125 + EPS ? 3 : b <= 0.25 + EPS ? 2 : b <= 0.5 + EPS ? 1 : 0;
}

/** Een strook tussen twee buren (`from` en `to` zijn plekken in de groep), of een stompje naar één kant. */
export type BeamSeg = { from: number; to: number; level: number } | { at: number; level: number; side: 1 | -1 };

/**
 * De waardestrepen van één groep, uit het aantal per stuk: de eerste over de hele groep, de volgende tussen buren die
 * er ook een hebben, anders een stompje (naar rechts bij het eerste stuk of als er een buur rechts is, anders links).
 */
export function beamSegments(levels: number[]): BeamSeg[] {
  const out: BeamSeg[] = [];
  for (let lv = 1; lv <= 3; lv++)
    for (let k = 0; k < levels.length; k++) {
      if (levels[k] < lv) continue;
      const nb = k + 1 < levels.length ? levels[k + 1] : undefined;
      if (nb !== undefined && nb >= lv) out.push({ from: k, to: k + 1, level: lv });
      else if (lv > 1 && !(k > 0 && levels[k - 1] >= lv)) out.push({ at: k, level: lv, side: nb !== undefined || k === 0 ? 1 : -1 });
    }
  return out;
}

export interface RhythmMark {
  /** Kwartnoten vanaf het begin van de maat. */
  at: number;
  /** Geschreven waarde. */
  dur: number;
  rest: boolean;
  /** Steeltje: geen (hele), kort (halve) of heel. */
  stem: "none" | "short" | "full";
  /** Vlaggetjes als hij niet in een groep zit. */
  flags: number;
  dot: boolean;
}

export interface BarRhythm {
  marks: RhythmMark[];
  /** Waardestrepen met plekken in `marks`. */
  beams: BeamSeg[];
  /** Triolen: van en tot (plekken in `marks`). */
  tuplets: { from: number; to: number }[];
}

/** Het ritme van één maat onder de tab. */
export function tabRhythm(events: BarEvent[]): BarRhythm {
  const marks: RhythmMark[] = events.map((e) => {
    const rest = !e.ids.length;
    const b = baseValue(e.dur);
    const stem = rest || b >= 4 - EPS ? "none" : b >= 2 - EPS ? "short" : "full";
    return { at: e.at, dur: e.dur, rest, stem, flags: rest || e.beam !== undefined ? 0 : beamLevels(e.dur), dot: !e.bar && isDottedValue(e.dur) };
  });
  const beams: BeamSeg[] = [];
  const groups = new Map<number, number[]>();
  events.forEach((e, i) => {
    if (e.beam !== undefined && e.ids.length) (groups.get(e.beam) ?? groups.set(e.beam, []).get(e.beam)!).push(i);
  });
  for (const idx of groups.values())
    for (const s of beamSegments(idx.map((i) => beamLevels(events[i].dur))))
      beams.push("at" in s ? { at: idx[s.at], level: s.level, side: s.side } : { from: idx[s.from], to: idx[s.to], level: s.level });
  const trips = new Map<number, number[]>();
  events.forEach((e, i) => {
    if (e.tuplet !== undefined) (trips.get(e.tuplet) ?? trips.set(e.tuplet, []).get(e.tuplet)!).push(i);
  });
  const tuplets = [...trips.values()].map((idx) => ({ from: idx[0], to: idx[idx.length - 1] }));
  return { marks, beams, tuplets };
}
