// Spelling van noten in de notatie (stap 2 van docs/notatie.md): welke letter, welk voorteken en welk octaaf een
// MIDI-toonhoogte krijgt in een toonsoort. De toonhoogte verandert nooit; alleen hoe hij er staat. Geen React; de
// controles staan met de hand uitgeschreven in scripts/verify-notation.ts.
//
// 1. Laddertonen krijgen de spelling van de ladder (`scaleSpelling`): F# majeur heeft een E#, Eb mineur een Cb.
// 2. Een andere toon is een laddertoon met een kruis erbij (de trap eronder verhoogd) of een mol (de trap erboven
//    verlaagd). In mineur zijn de verhoogde 6 en 7 altijd een kruis van die trap. Anders: een stijgende lijn een
//    kruis, een dalende een mol; zonder richting de gangbare keuze (majeur #1 b3 #4 b6 b7, mineur b2 #3 #4).
// 3. Een dubbel voorteken alleen als het niet anders kan, en Cb, Fb, E# en B# als losse toon alleen in toonsoorten
//    met vijf of meer voortekens.

import { parseNote, scaleSpelling, type Key } from "../theory";

/** Letter 0 tot 6 (C D E F G A B), voorteken -2 tot 2, octaaf zoals C4 = 60. */
export interface Spelled {
  letter: number;
  alter: number;
  octave: number;
}

const LETTERS = "CDEFGAB";
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

const mod = (x: number, m: number) => ((x % m) + m) % m;

/** De toonhoogte van een spelling. */
export const pitchOf = (s: Spelled) => (s.octave + 1) * 12 + LETTER_PC[s.letter] + s.alter;

/** "C#4", "Bb3", "Dbb4", "C##5". */
export function spelledName(s: Spelled): string {
  return LETTERS[s.letter] + (s.alter > 0 ? "#".repeat(s.alter) : "b".repeat(-s.alter)) + s.octave;
}

/** Spel `pitch` met deze letter; het octaaf volgt uit de toonhoogte (B#3 = 60, Cb5 = 71). */
export function withLetter(pitch: number, letter: number): Spelled {
  const l = mod(letter, 7);
  let alter = mod(pitch - LETTER_PC[l], 12);
  if (alter > 6) alter -= 12;
  return { letter: l, alter, octave: (pitch - LETTER_PC[l] - alter) / 12 - 1 };
}

interface Ladder {
  /** Per trap 0 tot 6: letter en toonhoogteklasse. */
  steps: { letter: number; pc: number }[];
  minor: boolean;
  /** Aantal voortekens in de voortekening. */
  sig: number;
  flats: boolean;
}

const ladders = new Map<string, Ladder>();
function ladder(key: Key): Ladder {
  const id = `${key.tonic}-${key.mode}`;
  let l = ladders.get(id);
  if (!l) {
    const names = scaleSpelling(key);
    const steps = names.map((n) => ({ letter: LETTERS.indexOf(n[0]), pc: parseNote(n) ?? 0 }));
    const acc = names.filter((n) => n.length > 1);
    l = { steps, minor: key.mode === "minor", sig: acc.length, flats: acc.some((n) => n.includes("b")) };
    ladders.set(id, l);
  }
  return l;
}

/** Welke chromatische tonen zonder richting een mol krijgen, als afstand in halve tonen boven de grondtoon. */
const FLAT_MAJOR = new Set([3, 8, 10]); // b3, b6, b7 (1 en 6 zijn #1 en #4)
const FLAT_MINOR = new Set([1]); // b2 (#3, #4 en de verhoogde 6 en 7 zijn kruisen)

/** Toon in een lijn: `next` is de volgende andere toonhoogte (voor de richting); `spell` is een zelf gekozen letter (0 C tot 6 B). */
export interface SpellContext {
  next?: number;
  spell?: number;
}

export function spellPitch(pitch: number, key: Key, ctx: SpellContext = {}): Spelled {
  if (ctx.spell !== undefined && ctx.spell >= 0 && ctx.spell <= 6) {
    // Een letter die meer dan twee voortekens zou vragen telt niet (de toonhoogte is intussen veranderd).
    const own = withLetter(pitch, ctx.spell);
    if (Math.abs(own.alter) <= 2) return own;
  }
  return spellBase(pitch, key, ctx.next);
}

function spellBase(pitch: number, key: Key, next?: number): Spelled {
  const lad = ladder(key);
  const pc = mod(pitch, 12);
  const hit = lad.steps.find((s) => s.pc === pc);
  if (hit) return withLetter(pitch, hit.letter);
  // Een chromatische toon ligt tussen twee trappen een hele toon uit elkaar.
  const below = lad.steps.findIndex((s) => s.pc === mod(pc - 1, 12));
  const above = lad.steps.findIndex((s) => s.pc === mod(pc + 1, 12));
  const sharp = withLetter(pitch, lad.steps[below].letter);
  const flat = withLetter(pitch, lad.steps[above].letter);
  // Mineur: de verhoogde 6 en 7 zijn een kruis van die trap, ook als dat E# of F## is (F# en G# mineur).
  if (lad.minor && (below === 5 || below === 6)) return sharp;
  // Geen dubbel voorteken als het anders kan.
  if (Math.abs(sharp.alter) > 1 && Math.abs(flat.alter) <= 1) return flat;
  if (Math.abs(flat.alter) > 1 && Math.abs(sharp.alter) <= 1) return sharp;
  // Cb, Fb, E# en B# alleen met vijf of meer voortekens.
  if (lad.sig < 5) {
    if (odd(sharp) && !odd(flat)) return flat;
    if (odd(flat) && !odd(sharp)) return sharp;
  }
  if (next !== undefined && next !== pitch) return next > pitch ? sharp : flat;
  const fromTonic = mod(pc - lad.steps[0].pc, 12);
  return (lad.minor ? FLAT_MINOR : FLAT_MAJOR).has(fromTonic) ? flat : sharp;
}

/** Een witte toets met een voorteken: Cb, Fb, E# of B#. */
const odd = (s: Spelled) => (s.letter === 0 || s.letter === 3 ? s.alter === -1 : s.letter === 2 || s.letter === 6 ? s.alter === 1 : false);

/** Een lijn van losse noten: de richting komt van de volgende andere toonhoogte. */
export function spellLine(pitches: number[], key: Key, spell: (number | undefined)[] = []): Spelled[] {
  return pitches.map((p, i) => {
    let next: number | undefined;
    for (let j = i + 1; j < pitches.length; j++)
      if (pitches[j] !== p) {
        next = pitches[j];
        break;
      }
    return spellPitch(p, key, { next, spell: spell[i] });
  });
}

/**
 * Een akkoord (laag naar hoog): elke toon los gespeld, maar nooit twee keer dezelfde letter op twee verschillende
 * toonhoogtes als een andere spelling van een chromatische toon dat oplost (F en F# wordt F en Gb).
 */
export function spellChord(pitches: number[], key: Key, ctx: SpellContext[] = []): Spelled[] {
  const out = pitches.map((p, i) => spellPitch(p, key, ctx[i]));
  const lad = ladder(key);
  for (let i = 0; i < out.length; i++) {
    for (let j = 0; j < out.length; j++) {
      if (i === j || out[i].letter !== out[j].letter || pitches[i] === pitches[j]) continue;
      // Verschuif de chromatische toon die niet zelf gekozen is.
      const k = [j, i].find((x) => ctx[x]?.spell === undefined && !lad.steps.some((s) => s.pc === mod(pitches[x], 12)));
      if (k === undefined) continue;
      const other = withLetter(pitches[k], out[k].letter + (pitches[k] > pitches[k === i ? j : i] ? 1 : -1));
      if (Math.abs(other.alter) <= 1 && !out.some((o, x) => x !== k && o.letter === other.letter && pitches[x] !== pitches[k])) out[k] = other;
    }
  }
  return out;
}

/** Het voorteken van elke letter in de voortekening van `key`. */
export function signatureAlters(key: Key): number[] {
  const alters = [0, 0, 0, 0, 0, 0, 0];
  for (const n of scaleSpelling(key)) alters[LETTERS.indexOf(n[0])] = n.length > 1 ? (n[1] === "#" ? n.length - 1 : -(n.length - 1)) : 0;
  return alters;
}

/** Het teken dat voor een noot staat: "#", "b", "##", "bb", "n" (herstellingsteken) of null. */
export type Accidental = "#" | "b" | "##" | "bb" | "n" | null;

/**
 * De voortekens van de noten in één maat, op volgorde: een voorteken geldt tot de maatstreep, voor dezelfde letter
 * in hetzelfde octaaf. De voortekening geldt voor elke letter in elk octaaf.
 */
export function accidentalsInBar(notes: Spelled[], key: Key): Accidental[] {
  const sig = signatureAlters(key);
  const now = new Map<string, number>();
  return notes.map((n) => {
    const id = `${n.letter}:${n.octave}`;
    const cur = now.get(id) ?? sig[n.letter];
    now.set(id, n.alter);
    if (cur === n.alter) return null;
    return n.alter === 0 ? "n" : n.alter === 1 ? "#" : n.alter === -1 ? "b" : n.alter === 2 ? "##" : "bb";
  });
}

/**
 * Waarschuwingsvoortekens (stap 10 van docs/notatie.md), zoals Dorico en MuseScore ze standaard zetten: had de maat
 * ervoor een voorteken op dezelfde letter in hetzelfde octaaf, dan krijgt de eerste noot met die letter en dat octaaf
 * in deze maat zijn voorteken tussen haakjes, ook als hij gewoon de voortekening volgt. Alleen de maat direct erna;
 * `skip` (het vervolg van een boog) telt als de eerste maar krijgt er geen. True per noot die er een krijgt.
 */
export function cautionaryInBar(notes: Spelled[], key: Key, prev: Spelled[] | null, prevKey: Key | null, skip: boolean[] = []): boolean[] {
  const was = new Map<string, number>();
  if (prev && prevKey) {
    const sig = signatureAlters(prevKey);
    const last = new Map<string, Spelled>();
    for (const n of prev) last.set(`${n.letter}:${n.octave}`, n);
    for (const [id, n] of last) if (n.alter !== sig[n.letter]) was.set(id, n.alter);
  }
  const sig = signatureAlters(key);
  const seen = new Set<string>();
  return notes.map((n, i) => {
    const id = `${n.letter}:${n.octave}`;
    if (seen.has(id)) return false;
    seen.add(id);
    if (skip[i]) return false;
    const p = was.get(id);
    return p !== undefined && p !== n.alter && n.alter === sig[n.letter];
  });
}

/** Het teken voor een verhoging of verlaging (0 is het herstellingsteken). */
export const accidentalOf = (alter: number): Accidental => (alter === 0 ? "n" : alter === 1 ? "#" : alter === -1 ? "b" : alter === 2 ? "##" : "bb");
