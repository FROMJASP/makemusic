// Van een MIDI-blok naar wat er op de balken staat (stap 2 van docs/notatie.md): per balk per maat de noten en rusten
// met hun spelling, plek op de balk en voortekens. Geen React; ScoreEditor.tsx tekent het, de controles staan in
// scripts/verify-notation.ts.

import type { Key } from "../theory";
import { barEvents, DEFAULT_SCORE, type BarEvent, type ScoreBar, type ScoreNote, type ScoreSettings } from "./rhythm";
import { accidentalOf, accidentalsInBar, cautionaryInBar, signatureAlters, spellChord, spellPitch, type Accidental, type Spelled } from "./spell";
import { clefsFor, GRAND_SPLIT, staffStep, stemDown, stepLetter, type Clef, type StaffKind } from "./layout";
import { drumPlace, type DrumPlace } from "./drums";

/** Notatie per spoor (`TrackSpec.score`). */
export interface TrackScore extends Partial<ScoreSettings> {
  staff?: StaffKind;
  /** Tab onder de notatie (`with`) of alleen tab (`only`); zonder: geen tab. */
  tab?: "with" | "only";
  /** Stemming (id uit tunings.ts); zonder: gitaar, of bas bij de balk Bass guitar. */
  tuning?: string;
  /** Capo op deze fret (de tab telt vanaf de capo). */
  capo?: number;
  /** Twee stemmen vanzelf scheiden (een noot die een langere andere noot overlapt); een eigen keuze per noot geldt altijd. */
  voices?: boolean;
  /** Dynamiek uit de aanslag tonen (zonder: aan). */
  dynamics?: boolean;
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
  /** Op een percussiebalk: de kop en plek van de klank. */
  drum?: DrumPlace;
  /** Waarschuwingsvoorteken (tussen haakjes): `acc` is dan het teken. */
  caut?: boolean;
  /** Schuine streep op de middelste lijn: alleen het ritme. */
  slash?: boolean;
}

export interface StaffEvent extends BarEvent {
  heads: Head[];
  down: boolean;
  /** Vervolg van een boog: dezelfde noten als het vorige stuk. */
  cont: boolean;
  /** Alleen in een maat met twee stemmen: 1 (steeltjes omhoog) of 2 (omlaag). */
  voice?: 1 | 2;
}

export interface Staff {
  clef: Clef;
  bars: StaffEvent[][];
}

export interface ScoreNoteIn extends ScoreNote {
  spell?: number;
  /** Eigen keuze van de stem (1 of 2). */
  voice?: number;
  /** Als schuine streep (ritme zonder toonhoogte). */
  slash?: boolean;
  /** Voorteken altijd tonen, tussen haakjes of verbergen (Note.accShow). */
  accShow?: "show" | "paren" | "hide";
}

/**
 * Een eigen keuze voor het voorteken van één kop, na de regels (`acc`/`caut` zoals ze die zetten). Verbergen laat de
 * stand van de maat staan: de volgende noot op die letter rekent alsof het teken er stond.
 */
export function forcedAcc(alter: number, acc: Accidental, caut: boolean, mode: ScoreNoteIn["accShow"]): { acc: Accidental; caut: boolean } {
  if (mode === "hide") return { acc: null, caut: false };
  if (mode === "show") return { acc: acc ?? accidentalOf(alter), caut: false };
  if (mode === "paren") return { acc: accidentalOf(alter), caut: true };
  return { acc, caut };
}

/**
 * De stem van elke noot (1 of 2). Een eigen keuze (`voice`) geldt altijd. Met `auto` scheidt hij lijnen die over
 * elkaar heen liggen: begint een noot terwijl een eerder begonnen noot nog klinkt (allebei meer dan een halve
 * rasterstap), dan gaat de lagere van de twee naar stem 2. Zo krijgt een gitaar met een doorklinkende bas, of een
 * piano met een liggende bovenstem, twee stemmen; akkoorden (zelfde begin) blijven samen.
 */
export function splitVoices(notes: ScoreNoteIn[], auto: boolean, q = 0.25): Map<string, 1 | 2> {
  const out = new Map<string, 1 | 2>();
  for (const n of notes) out.set(n.id, n.voice === 2 ? 2 : 1);
  if (!auto) return out;
  const free = (n: ScoreNoteIn) => n.voice !== 1 && n.voice !== 2;
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const h = q / 2;
  for (const n of sorted) {
    const under = sorted.filter((m) => m.start < n.start - h && m.start + m.length > n.start + h);
    if (!under.length) continue;
    if (n.pitch > Math.max(...under.map((m) => m.pitch))) {
      for (const m of under) if (free(m)) out.set(m.id, 2);
    } else if (free(n)) out.set(n.id, 2);
  }
  return out;
}

/** Secunden in een akkoord: de ene kop naast de stok (stok omhoog de bovenste, omlaag de onderste). */
function placeSides(heads: Head[], down: boolean) {
  for (const x of heads) x.side = false;
  const sorted = [...heads].sort((a, b) => a.step - b.step);
  if (down) {
    for (let j = sorted.length - 2; j >= 0; j--) if (sorted[j + 1].step - sorted[j].step === 1 && !sorted[j + 1].side) sorted[j].side = true;
  } else {
    for (let j = 1; j < sorted.length; j++) if (sorted[j].step - sorted[j - 1].step === 1 && !sorted[j - 1].side) sorted[j].side = true;
  }
}

/**
 * De balken van een blok. `keyAt` geeft de toonsoort op een tel van de inhoud. Bij twee balken (piano) gaan de noten
 * vanaf de middelste C naar de bovenste.
 */
export function buildScore(
  notes: ScoreNoteIn[],
  bars: ScoreBar[],
  keyAt: (q: number) => Key,
  kind: StaffKind | undefined,
  set: ScoreSettings,
  opts: { voices?: boolean } = {},
): Staff[] {
  const clefs = clefsFor(kind, notes.map((n) => n.pitch));
  const byId = new Map(notes.map((n) => [n.id, n]));
  return clefs.map((clef, i) => {
    const mine = clefs.length === 2 ? notes.filter((n) => (i === 0 ? n.pitch >= GRAND_SPLIT : n.pitch < GRAND_SPLIT)) : notes;
    // Drums: de voeten in stem 2, de handen in stem 1 (een eigen keuze per noot geldt ook hier).
    const vOf =
      clef === "perc"
        ? new Map(mine.map((n) => [n.id, (n.voice === 1 || n.voice === 2 ? n.voice : drumPlace(n.pitch).voice) as 1 | 2]))
        : splitVoices(mine, !!opts.voices, set.q);
    const second = mine.filter((n) => vOf.get(n.id) === 2);
    const lines = second.length ? [mine.filter((n) => vOf.get(n.id) !== 2), second] : [mine];
    const perVoice = lines.map((list) => voiceEvents(list, bars, keyAt, clef, set, byId));
    // Een maat met noten in stem 2: beide stemmen, steeltjes vast omhoog en omlaag. Anders alleen stem 1.
    const out: StaffEvent[][] = bars.map((_, bi) => {
      if (perVoice.length < 2 || !perVoice[1][bi].some((e) => e.heads.length))
        return clef === "perc" ? perVoice[0][bi].map((e) => ({ ...e, down: false })) : perVoice[0][bi];
      const one = perVoice[0][bi].map((e) => ({ ...e, voice: 1 as const, down: false }));
      const two = perVoice[1][bi].map((e) => ({ ...e, voice: 2 as const, down: true }));
      return [...one, ...two].sort((a, b) => a.at - b.at || a.voice - b.voice);
    });
    for (const bar of out) for (const e of bar) placeSides(e.heads, e.down);
    // Voortekens per maat (beide stemmen in tijdsvolgorde); het vervolg van een boog krijgt er geen. Daarna de
    // waarschuwingsvoortekens uit de maat ervoor (tussen haakjes).
    // Een schuine streep heeft geen toonhoogte: hij telt niet mee.
    let prev: Spelled[] | null = null;
    out.forEach((bar, bi) => {
      const pairs = bar.flatMap((e) => e.heads.filter((h) => !h.slash).map((h) => ({ h, cont: e.cont })));
      const spelled = pairs.map((x) => x.h.spelled);
      const key = keyAt(bars[bi].start);
      const accs = accidentalsInBar(spelled, key);
      const caut = cautionaryInBar(spelled, key, prev, bi ? keyAt(bars[bi - 1].start) : null, pairs.map((x) => x.cont));
      let k = 0;
      for (const { h, cont } of pairs) {
        {
          h.acc = cont || clef === "perc" ? null : accs[k];
          if (!h.acc && caut[k] && clef !== "perc") {
            h.acc = accidentalOf(h.spelled.alter);
            h.caut = true;
          }
          const mode = byId.get(h.id)?.accShow;
          if (mode && !cont && clef !== "perc") {
            const f = forcedAcc(h.spelled.alter, h.acc, !!h.caut, mode);
            h.acc = f.acc;
            if (f.caut) h.caut = true;
            else delete h.caut;
          }
          k++;
        }
      }
      prev = spelled;
    });
    return { clef, bars: out };
  });
}

/** De stukken van één stem: spelling, plek op de balk, natuurlijke stokrichting en bogen. */
function voiceEvents(mine: ScoreNoteIn[], bars: ScoreBar[], keyAt: (q: number) => Key, clef: Clef, set: ScoreSettings, byId: Map<string, ScoreNoteIn>): StaffEvent[][] {
  const evs = barEvents(mine, bars, set);
  // De volgende andere toonhoogte voor de richting van een losse chromatische noot.
  const flat = evs.flatMap((b, bi) => b.map((e) => ({ e, bi })));
  const out: StaffEvent[][] = evs.map(() => []);
  let prevTie: BarEvent | null = null;
  let prevHeads: Head[] = [];
  flat.forEach(({ e, bi }, k) => {
    const key = keyAt(bars[bi].start + e.at);
    let heads: Head[] = [];
    const cont = !!prevTie && prevTie.ids.join() === e.ids.join() && e.ids.length > 0;
    if (cont && clef !== "perc") {
      // Het vervolg van een boog is dezelfde noot: dezelfde spelling, ook in een nieuwe toonsoort (Ab blijft Ab).
      heads = prevHeads.map((h) => ({ id: h.id, pitch: h.pitch, spelled: h.spelled, step: h.step, acc: null, side: false }));
    } else if (clef === "perc") {
      // Geen toon maar een klank: de plek uit de GM-map, de letter alleen om te tekenen (geen voortekens).
      heads = e.ids.map((id, j) => {
        const drum = drumPlace(e.pitches[j]);
        return { id, pitch: e.pitches[j], spelled: { ...stepLetter(drum.step, "perc"), alter: 0 }, step: drum.step, acc: null, side: false, drum };
      });
    } else if (e.ids.length === 1) {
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
    // Schuine strepen: alle noten van dit stuk een streep op de middelste lijn, het steeltje omhoog.
    const slashed = heads.length > 0 && e.ids.every((id) => byId.get(id)?.slash);
    if (slashed) for (const h of heads) Object.assign(h, { step: 4, acc: null, side: false, slash: true });
    const down = slashed ? false : stemDown(heads.map((h) => h.step));
    prevTie = e.tie ? e : null;
    prevHeads = heads;
    out[bi].push({ ...e, heads, down, cont });
  });
  return out;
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
