// Expression maps (zoals Cubase): articulaties per noot voor bibliotheken met keyswitches (orkest, gitaar, koor).
// Een spoor heeft een map met articulaties; elke articulatie zegt wat het instrument moet krijgen om te wisselen
// (een keyswitch-noot, een CC, een programmawissel en/of een ander kanaal). Een noot draagt de id van zijn
// articulatie (`Note.art`); bij afspelen gaat vlak voor een noot die een andere articulatie heeft dan de vorige
// noot de wissel mee. Zonder `art` geldt de eerste articulatie van de map (de standaard). Alleen voor een
// instrument-plug-in of extern instrument: het eigen instrument kent geen articulaties. Geen React; het rekenwerk
// staat in scripts/verify-articulation.ts.

import type { CcEvent } from "./midiCc";

export interface Articulation {
  id: string;
  name: string;
  /** Kort label op de noot (hooguit vier tekens); zonder: de eerste letters van de naam. */
  short?: string;
  /** Keyswitch: deze noot (0 tot 127) met deze aanslag (standaard 100). */
  key?: number;
  keyVel?: number;
  /** Een controller: nummer en waarde. */
  cc?: { num: number; v: number };
  /** Programmawissel 0 tot 127. */
  program?: number;
  /** Ander kanaal (0 tot 15) dan het spoor: telt op bij het kanaal van het spoor. */
  ch?: number;
}

export interface ArtMap {
  name: string;
  arts: Articulation[];
}

/** Hoe lang een keyswitch-noot klinkt, in seconden (kort, zodat hij nooit over een volgende valt). */
export const KEYSWITCH_SEC = 0.02;

export const MAX_ARTS = 32;

/** Het label op een noot. */
export const artShort = (a: Articulation) => (a.short?.trim() || a.name.trim().slice(0, 3) || "?").slice(0, 4);

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(x)));
const int = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);

/** Een map netjes: geldige waarden, unieke id's, hooguit `MAX_ARTS`. Null als hij niet te lezen is. */
export function cleanArtMap(m: unknown): ArtMap | null {
  if (!m || typeof m !== "object") return null;
  const raw = m as { name?: unknown; arts?: unknown };
  if (!Array.isArray(raw.arts)) return null;
  const seen = new Set<string>();
  const arts: Articulation[] = [];
  for (const a of raw.arts as Record<string, unknown>[]) {
    if (!a || typeof a.id !== "string" || !a.id || seen.has(a.id) || arts.length >= MAX_ARTS) continue;
    seen.add(a.id);
    const out: Articulation = { id: a.id, name: typeof a.name === "string" ? a.name.slice(0, 40) : "" };
    if (typeof a.short === "string" && a.short.trim()) out.short = a.short.trim().slice(0, 4);
    const key = int(a.key);
    if (key !== undefined) out.key = clamp(key, 0, 127);
    const kv = int(a.keyVel);
    if (kv !== undefined && out.key !== undefined) out.keyVel = clamp(kv, 1, 127);
    const cc = a.cc as { num?: unknown; v?: unknown } | undefined;
    if (cc && int(cc.num) !== undefined && int(cc.v) !== undefined) out.cc = { num: clamp(cc.num as number, 0, 119), v: clamp(cc.v as number, 0, 127) };
    const pg = int(a.program);
    if (pg !== undefined) out.program = clamp(pg, 0, 127);
    const ch = int(a.ch);
    if (ch !== undefined && ch !== 0) out.ch = clamp(ch, 0, 15);
    arts.push(out);
  }
  return { name: typeof raw.name === "string" ? raw.name.slice(0, 60) : "", arts };
}

/** Ingebouwde maps om mee te beginnen. Keyswitches van C1 (24) omhoog, of CC 32 met een waarde per articulatie. */
export const ART_TEMPLATES: { id: string; map: () => ArtMap }[] = [
  {
    id: "keys",
    map: () => ({
      name: "Keyswitches",
      arts: [
        ["Sustain", "sus"],
        ["Legato", "leg"],
        ["Staccato", "stc"],
        ["Spiccato", "spc"],
        ["Pizzicato", "piz"],
        ["Tremolo", "trm"],
      ].map(([name, short], i) => ({ id: `ks${i}`, name, short, key: 24 + i })),
    }),
  },
  {
    id: "cc32",
    map: () => ({
      name: "CC 32",
      arts: [
        ["Long", "lng", 1],
        ["Legato", "leg", 20],
        ["Short", "sht", 40],
        ["Pizzicato", "piz", 56],
      ].map(([name, short, v], i) => ({ id: `cc${i}`, name: name as string, short: short as string, cc: { num: 32, v: v as number } })),
    }),
  },
];

/** Een noot in seconden zoals de motor hem krijgt, met de id van zijn articulatie. */
export interface ArtNote {
  start: number;
  length: number;
  pitch: number;
  vel: number;
  rel?: number;
  ch?: number;
  art?: string;
}

/**
 * De noten van een spoor met zijn articulaties: vóór elke noot waarvan de articulatie anders is dan die van de vorige
 * (op volgorde van begin; zonder `art` de eerste van de map), op hetzelfde moment, de keyswitch-noot, de CC en de
 * programmawissel. De motor zet controllers vóór noten en noten op hetzelfde monster op toonhoogte, en keyswitches
 * liggen onder het speelbereik, dus de wissel gaat altijd eerst. Een articulatie met een kanaal zet `ch` van de noot.
 * Ook bij het begin van elk nieuw stuk (`resetAt`, de begintijden van de blokken) gaat de wissel opnieuw mee, zodat
 * afspelen vanaf een blok de goede klank heeft. Zonder map: de noten zonder `art`, niets erbij.
 */
export function articulate(notes: ArtNote[], map: ArtMap | undefined, resetAt: number[] = []): { notes: ArtNote[]; ccs: CcEvent[] } {
  const strip = (n: ArtNote): ArtNote => {
    const { art: _a, ...rest } = n;
    void _a;
    return rest;
  };
  if (!map?.arts.length) return { notes: notes.map(strip), ccs: [] };
  const byId = new Map(map.arts.map((a) => [a.id, a]));
  const resets = [...resetAt].sort((a, b) => a - b);
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const out: ArtNote[] = [];
  const ccs: CcEvent[] = [];
  let cur: string | null = null;
  let r = 0;
  for (const n of sorted) {
    while (r < resets.length && resets[r] <= n.start + 1e-9) {
      cur = null;
      r++;
    }
    const a = (n.art && byId.get(n.art)) || map.arts[0];
    if (a.id !== cur) {
      cur = a.id;
      if (a.key !== undefined) out.push({ start: n.start, length: KEYSWITCH_SEC, pitch: a.key, vel: a.keyVel ?? 100, ...(a.ch ? { ch: a.ch } : {}) });
      if (a.cc) ccs.push([n.start, a.ch ? (a.ch << 4) : 0, a.cc.num, a.cc.v]);
      if (a.program !== undefined) ccs.push([n.start, 3 | (a.ch ? a.ch << 4 : 0), 0, a.program]);
    }
    const s = strip(n);
    out.push(a.ch ? { ...s, ch: a.ch } : s);
  }
  return { notes: out.sort((x, y) => x.start - y.start || x.pitch - y.pitch), ccs };
}

/** Een notenaam ("C1", "F#2") of een getal als toonhoogte; undefined als het leeg of onleesbaar is. */
export function parseKey(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  if (/^\d+$/.test(t)) return Math.min(127, Number(t));
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(t);
  if (!m) return undefined;
  const pc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase() as "c"] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  const n = (Number(m[3]) + 1) * 12 + pc;
  return n >= 0 && n <= 127 ? n : undefined;
}

/** Of een spoor articulaties stuurt. */
export const hasArts = (tr: { artMap?: ArtMap }) => !!tr.artMap?.arts.length;
