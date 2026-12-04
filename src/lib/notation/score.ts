// Van een MIDI-blok naar wat er op de balken staat (stap 2 van docs/notatie.md): per balk per maat de noten en rusten
// met hun spelling, plek op de balk en voortekens. Geen React; ScoreEditor.tsx tekent het, de controles staan in
// scripts/verify-notation.ts.

import type { Key } from "../theory";
import { barEvents, DEFAULT_SCORE, type BarEvent, type ScoreBar, type ScoreNote, type ScoreSettings } from "./rhythm";
import { accidentalsInBar, signatureAlters, spellChord, spellPitch, type Accidental, type Spelled } from "./spell";
import { clefsFor, GRAND_SPLIT, staffStep, stemDown, type Clef, type StaffKind } from "./layout";

/** Notatie per spoor (`TrackSpec.score`). */
export interface TrackScore extends Partial<ScoreSettings> {
  staff?: StaffKind;
  /** Tab onder de notatie (`with`) of alleen tab (`only`); zonder: geen tab. */
  tab?: "with" | "only";
  /** Stemming (id uit tunings.ts); zonder: gitaar, of bas bij de balk Bass guitar. */
  tuning?: string;
  /** Capo op deze fret (de tab telt vanaf de capo). */
  capo?: number;
}

export const Q_CHOICES = [1, 0.5, 0.25, 0.125] as const;

export function scoreSettings(t: TrackScore | undefined): ScoreSettings {
  const q = Q_CHOICES.find((x) => x === t?.q) ?? DEFAULT_SCORE.q;
  return {
    q,
    tuplets: t?.tuplets ?? DEFAULT_SCORE.tuplets,
    clean: t?.clean ?? DEFAULT_SCORE.clean,
    noOverlap: t?.noOverlap ?? DEFAULT_SCORE.noOverlap,
  };
}

/** Een notenkop: welke noot, waar op de balk, welk voorteken. */
export interface Head {
  id: string;
  pitch: number;
  spelled: Spelled;
  step: number;
  acc: Accidental;
  /** Naast de stok gezet (secunde in een akkoord). */
  side: boolean;
}

export interface StaffEvent extends BarEvent {
  heads: Head[];
  down: boolean;
  /** Vervolg van een boog: dezelfde noten als het vorige stuk. */
  cont: boolean;
}

export interface Staff {
  clef: Clef;
  bars: StaffEvent[][];
}

export interface ScoreNoteIn extends ScoreNote {
  spell?: number;
}

/**
 * De balken van een blok. `keyAt` geeft de toonsoort op een tel van de inhoud. Bij twee balken (piano) gaan de noten
 * vanaf de middelste C naar de bovenste.
 */
export function buildScore(notes: ScoreNoteIn[], bars: ScoreBar[], keyAt: (q: number) => Key, kind: StaffKind | undefined, set: ScoreSettings): Staff[] {
  const clefs = clefsFor(kind, notes.map((n) => n.pitch));
  const byId = new Map(notes.map((n) => [n.id, n]));
  return clefs.map((clef, i) => {
    const mine = clefs.length === 2 ? notes.filter((n) => (i === 0 ? n.pitch >= GRAND_SPLIT : n.pitch < GRAND_SPLIT)) : notes;
    const evs = barEvents(mine, bars, set);
    // De volgende andere toonhoogte voor de richting van een losse chromatische noot.
    const flat = evs.flatMap((b, bi) => b.map((e) => ({ e, bi })));
    const out: StaffEvent[][] = evs.map(() => []);
    let prevTie: BarEvent | null = null;
    flat.forEach(({ e, bi }, k) => {
      const key = keyAt(bars[bi].start + e.at);
      let heads: Head[] = [];
      if (e.ids.length === 1) {
        let next: number | undefined;
        for (let j = k + 1; j < flat.length; j++) {
          const p = flat[j].e.pitches[0];
          if (p !== undefined && p !== e.pitches[0]) {
            next = p;
            break;
          }
        }
        const sp = spellPitch(e.pitches[0], key, { next, spell: byId.get(e.ids[0])?.spell });
        heads = [{ id: e.ids[0], pitch: e.pitches[0], spelled: sp, step: staffStep(sp, clef), acc: null, side: false }];
      } else if (e.ids.length) {
        const sps = spellChord(e.pitches, key, e.ids.map((id) => ({ spell: byId.get(id)?.spell })));
        heads = e.ids.map((id, j) => ({ id, pitch: e.pitches[j], spelled: sps[j], step: staffStep(sps[j], clef), acc: null, side: false }));
      }
      const down = stemDown(heads.map((h) => h.step));
      // Secunden in een akkoord: de ene kop naast de stok (stok omhoog de bovenste, omlaag de onderste).
      const sorted = [...heads].sort((a, b) => a.step - b.step);
      if (down) {
        for (let j = sorted.length - 2; j >= 0; j--) if (sorted[j + 1].step - sorted[j].step === 1 && !sorted[j + 1].side) sorted[j].side = true;
      } else {
        for (let j = 1; j < sorted.length; j++) if (sorted[j].step - sorted[j - 1].step === 1 && !sorted[j - 1].side) sorted[j].side = true;
      }
      const cont = !!prevTie && prevTie.ids.join() === e.ids.join() && e.ids.length > 0;
      prevTie = e.tie ? e : null;
      out[bi].push({ ...e, heads, down, cont });
    });
    // Voortekens per maat; het vervolg van een boog krijgt er geen.
    out.forEach((bar, bi) => {
      const list = bar.flatMap((e) => e.heads);
      const accs = accidentalsInBar(list.map((h) => h.spelled), keyAt(bars[bi].start));
      let i = 0;
      for (const e of bar)
        for (const h of e.heads) {
          h.acc = e.cont ? null : accs[i];
          i++;
        }
    });
    return { clef, bars: out };
  });
}

const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

/**
 * Een noot `steps` plekken op de balk verschuiven (een lijn of ruimte per stap): de nieuwe letter krijgt het voorteken
 * van de voortekening van `to` (de toonsoort op de nieuwe plek), behalve bij hele octaven. Zo loopt slepen over de
 * toonladder.
 */
export function moveDiatonic(pitch: number, steps: number, from: Key, to: Key = from, spell?: number): number {
  const sp = spellPitch(pitch, from, { spell });
  const d = sp.octave * 7 + sp.letter + steps;
  const letter = ((d % 7) + 7) % 7;
  // Een hele octaaf houdt het eigen voorteken (C#4 naar C#5); anders geldt de voortekening.
  const own = steps % 7 === 0 ? sp.alter - signatureAlters(from)[sp.letter] : 0;
  const p = (Math.floor(d / 7) + 1) * 12 + LETTER_PC[letter] + signatureAlters(to)[letter] + own;
  return Math.max(0, Math.min(127, p));
}
