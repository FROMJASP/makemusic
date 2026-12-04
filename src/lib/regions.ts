// Regions, zoals in Pro Tools: een stuk uit een opname op een plek op de
// tijdlijn. Knippen, bijsnijden, verschuiven en fades veranderen alleen deze
// gegevens; het geluid zelf blijft onaangeraakt. Geen browser, geen React: het
// rekenwerk staat in scripts/verify-theory.ts.
//
// Een region staat op de tijdlijn in maten (`start`), en neemt uit zijn take
// `length` seconden vanaf `offset` seconden in het bestand. Het geluid wordt
// niet opgerekt: een seconde in het bestand is een seconde op de tijdlijn, en
// hoeveel maten dat is hangt van het tempo van het stuk af.
//
// Tempo- en maatsoortwisselingen (`SongData.tempos`, `meters`): waar een seconde
// in maten valt zegt de tempokaart (src/lib/tempoMap.ts). Daarom krijgt alles hier
// een `RegionTime` (kaart plus snelheid per region), nooit een kaal tempo.
//
// Tape-stand (`SongData.tape`): dan speelt een region zoals een bandrecorder met
// varispeed, met snelheid `tempo op zijn begin / tempo van de opname`. Sneller is
// ook hoger. `offset`, `length` en de fades blijven seconden in het bestand.
//
// Elastisch (`Region.elastic`, docs/stretch.md): zoals Elastic Audio, Flex en Warp. De region
// heeft een eigen tempo (`bpm`, tellen per minuut in het bestand) en ligt in tellen op de
// tijdlijn: verandert het tempo of de tempokaart, dan wordt hij langer of korter en blijft de
// toon. Transponeren (`pitch`) kan los daarvan. Alleen de motor rekent dit (stretch.rs); de
// browser speelt een elastische region als tape (op de goede plek, niet op de goede toon).

import { heardTake } from "./regionFx";
import { fadeEnv, xfadeShape, type FadeShape, type XfadeKind } from "./fadeShape";
import type { GainPoint } from "./clipGain";
import type { Take } from "@/db/schema";
import { totalBars, tracksOf, type SongData } from "./song";
import { compForTrack, trackOfTake } from "./timeline";
import { timeMap, type TimeMap } from "./tempoMap";

export interface Region {
  id: string;
  takeId: string;
  /** Waar hij begint, in maten vanaf nul. */
  start: number;
  /** Vanaf waar in het bestand, in seconden. */
  offset: number;
  /** Hoe lang, in seconden. */
  length: number;
  /** Fade in en fade out, in seconden. */
  fadeIn: number;
  fadeOut: number;
  /** Vorm van de fades (fadeShape.ts); zonder is recht. */
  fadeInShape?: FadeShape;
  fadeOutShape?: FadeShape;
  /** Eigen volume van deze region, in decibel. */
  gainDb?: number;
  /** Clip gain: een lijn met punten bovenop `gainDb` (clipGain.ts), op seconden in het bestand. */
  gainLine?: GainPoint[];
  /** Elastisch: het tempo van het bestand; de region volgt de tellen, de toon blijft. `mode`:
   *  zonder is polyfoon (alles), "rhythmic" knipt op de aanslagen (drums, geen voor-echo). */
  elastic?: {
    bpm: number;
    mode?: "rhythmic";
    /** Warp-markers (audio kwantiseren, docs/quantize.md): paren (seconde in het bestand, seconde
     *  "zoals het klinkt"). Zonder markers klinkt seconde `f` als `f`; ertussen rechte lijnen,
     *  ervoor en erna schuift alles mee met het eerste of laatste paar. Oplopend in beide. */
    markers?: [number, number][];
  };
  /** Transponeren in halve tonen (cents als breuk), -24 tot 24. */
  pitch?: number;
  /** Eigen kleur (anders die van het spoor). */
  color?: string;
  /** Gedempt: blijft liggen, klinkt nergens (afspelen, motor, export). */
  mute?: boolean;
  /** Vergrendeld: niet te verplaatsen, bij te snijden of te wissen. */
  locked?: boolean;
  /** Effecten op alleen deze region, vóór de inserts van het spoor (regionFx.ts). */
  fx?: import("./regionFx").RegionFx;
}

/** Hoe ver een elastische region mag uitrekken of krimpen ten opzichte van zijn eigen snelheid. */
export const MIN_STRETCH = 0.25;
export const MAX_STRETCH = 4;
/** Transponeren: twee octaven op en neer. */
export const MAX_PITCH = 24;

/** Of de motor deze region moet uitrekenen (elastisch of getransponeerd). */
export function isElastic(r: Region): boolean {
  return !!r.elastic || !!r.pitch;
}

/** Korter dan dit wordt een region niet; anders verdwijnt hij onder je muis. */
export const MIN_LENGTH = 0.05;

/**
 * Hoe regions in de tijd liggen: de tempokaart van het stuk plus per region de
 * afspeelsnelheid (1, behalve in de tape-stand). Een seconde in het bestand duurt
 * `1 / rate` seconden op de tijdlijn; waar dat in maten valt zegt de kaart.
 * Geef regionfuncties nooit een kaal tempo: altijd dit.
 */
export interface RegionTime {
  map: TimeMap;
  rate(r: Region): number;
  /** Zonder wisselingen: seconden in het bestand per maat (zoals vroeger, tot op het bitje). */
  perBar(r: Region): number;
}

/** Snelheid van tape: niet trager dan een kwart, niet sneller dan vier keer. */
export const MIN_RATE = 0.25;
export const MAX_RATE = 4;

/** Zonder tape-stand: een seconde is een seconde. */
export function plainTime(map: TimeMap): RegionTime {
  const per = map.secBetween(0, 1);
  return { map, rate: (r) => (r.elastic ? map.bpmAt(r.start) / r.elastic.bpm : 1), perBar: (r) => (r.elastic ? 240 / r.elastic.bpm : per) };
}

/**
 * Hoe de regions van een stuk in de tijd liggen. Met tape-stand speelt een region
 * met `tempo op zijn begin / tempo van de opname` (begrensd), zodat hij op zijn
 * maten blijft; binnen een tempowissel houdt hij die snelheid.
 */
export function regionTime(song: SongData, takes: readonly Take[]): RegionTime {
  const map = timeMap(song);
  if (!song.tape) return plainTime(map);
  const byId = new Map(takes.map((t) => [t.id, t.bpm]));
  const tempoOf = (r: Region) => {
    const at = map.bpmAt(r.start);
    const tb = byId.get(r.takeId);
    if (!tb || !(tb > 0)) return at;
    return Math.max(at / MAX_RATE, Math.min(at / MIN_RATE, tb));
  };
  // Een elastische region volgt zijn eigen tempo, ook met tape-stand aan.
  return {
    map,
    rate: (r) => map.bpmAt(r.start) / (r.elastic ? r.elastic.bpm : tempoOf(r)),
    perBar: (r) => 240 / (r.elastic ? r.elastic.bpm : tempoOf(r)),
  };
}

/** Met warp-markers: van seconde in het bestand naar seconde zoals het klinkt. */
export function warpOf(m: readonly [number, number][], f: number): number {
  if (!m.length) return f;
  if (f <= m[0][0]) return f + m[0][1] - m[0][0];
  const last = m[m.length - 1];
  if (f >= last[0]) return f + last[1] - last[0];
  let i = 1;
  while (m[i][0] < f) i++;
  const [a, b] = [m[i - 1], m[i]];
  return a[1] + ((f - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
}

/** Terug: van seconde zoals het klinkt naar seconde in het bestand. */
export function unwarpOf(m: readonly [number, number][], v: number): number {
  if (!m.length) return v;
  if (v <= m[0][1]) return v - m[0][1] + m[0][0];
  const last = m[m.length - 1];
  if (v >= last[1]) return v - last[1] + last[0];
  let i = 1;
  while (m[i][1] < v) i++;
  const [a, b] = [m[i - 1], m[i]];
  return a[0] + ((v - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
}

/** Of een region warp-markers heeft. */
export function hasMarkers(r: Region): boolean {
  return !!r.elastic?.markers?.length;
}

/** Waar seconde nul van het bestand zou klinken, in kwartnoten (met markers: zijn "nulpunt"). */
function zeroQ(rt: RegionTime, r: Region): number {
  const e = r.elastic!;
  return rt.map.qAt(r.start) - (warpOf(e.markers ?? [], r.offset) * e.bpm) / 60;
}

/** Elastisch met markers: de seconde in het bestand die op kwartnoot `q` klinkt. */
export function fileAtQ(rt: RegionTime, r: Region, q: number): number {
  const e = r.elastic!;
  return unwarpOf(e.markers ?? [], ((q - zeroQ(rt, r)) * 60) / e.bpm);
}

/** En andersom: op welke kwartnoot seconde `f` van het bestand klinkt. */
export function qOfFile(rt: RegionTime, r: Region, f: number): number {
  const e = r.elastic!;
  return zeroQ(rt, r) + (warpOf(e.markers ?? [], f) * e.bpm) / 60;
}

/** Seconden in het bestand van region `r` tussen maat `a` en maat `b`. */
export function fileSec(rt: RegionTime, r: Region, a: number, b: number): number {
  if (hasMarkers(r)) return fileAtQ(rt, r, rt.map.qAt(b)) - fileAtQ(rt, r, rt.map.qAt(a));
  if (rt.map.constant) return (b - a) * rt.perBar(r);
  // Elastisch: een tel is altijd evenveel seconden van het bestand, wat het tempo ook doet.
  if (r.elastic) return (rt.map.quartersBetween(a, b) * 60) / r.elastic.bpm;
  return rt.map.secBetween(a, b) * rt.rate(r);
}

/** De plek in maten `seconds` (in het bestand van `r`) na maat `from`. */
export function barAfterFile(rt: RegionTime, r: Region, from: number, seconds: number): number {
  if (hasMarkers(r)) return rt.map.barOfQ(qOfFile(rt, r, fileAtQ(rt, r, rt.map.qAt(from)) + seconds));
  if (rt.map.constant) return from + seconds / rt.perBar(r);
  if (r.elastic) return rt.map.barOfQ(rt.map.qAt(from) + (seconds * r.elastic.bpm) / 60);
  return rt.map.barAfter(from, seconds / rt.rate(r));
}

/** Een functie die per region zijn snelheid geeft, voor afspelen en exporteren. */
export function rateOf(song: SongData, takes: readonly Take[]): (r: Region) => number {
  const rt = regionTime(song, takes);
  return (r) => rt.rate(r);
}

export function regionEnd(r: Region, rt: RegionTime): number {
  return barAfterFile(rt, r, r.start, r.length);
}

/** Hoe lang het bestand van een take is, in seconden. */
export function takeSeconds(take: Take): number {
  return Math.max(0, take.durationMs / 1000);
}

/** Fades passen samen in de region en zijn nooit negatief. */
function fit(r: Region): Region {
  const length = Math.max(MIN_LENGTH, r.length);
  let fadeIn = Math.max(0, Math.min(r.fadeIn, length));
  let fadeOut = Math.max(0, Math.min(r.fadeOut, length));
  if (fadeIn + fadeOut > length) {
    const k = length / (fadeIn + fadeOut);
    fadeIn *= k;
    fadeOut *= k;
  }
  return { ...r, length, fadeIn, fadeOut };
}

/**
 * De regions van een spoor. Nieuwe projecten bewaren ze (`regions`); oudere
 * stukken hebben alleen een keuze per maat (de comp), en daar maken we ze uit:
 * elk aaneengesloten stuk uit dezelfde take wordt één region, precies zoals het
 * daarvoor klonk.
 */
/** Wat er van een spoor klinkt: zijn regions zonder de gedempte. Elk geluidspad gebruikt deze. */
export function heardRegions(song: SongData, takes: Take[], trackId: string, firstTrackId: string): Region[] {
  // Met effecten op de region (regionFx.ts) en een geldige gerekende take klinkt die take.
  return regionsOf(song, takes, trackId, firstTrackId).filter((r) => !r.mute).map(heardTake);
}

export function regionsOf(song: SongData, takes: Take[], trackId: string, firstTrackId: string): Region[] {
  const own = song.regions?.[trackId];
  if (own) return own;
  // Oude stukken: van voor de tempokaart, dus met het tempo van de opname per maat.
  const bpm = song.bpm ?? 92;
  const per = (t: Take) => 240 / (song.tape && t.bpm > 0 ? t.bpm : bpm);
  const comp = compForTrack(song, takes, trackId, firstTrackId);
  const mine = takes.filter((t) => trackOfTake(t, firstTrackId) === trackId);
  const out: Region[] = [];
  const bars = Object.keys(comp).map(Number).sort((a, b) => a - b);
  for (const bar of bars) {
    const take = mine.find((t) => t.id === comp[String(bar)]);
    if (!take) continue;
    const last = out[out.length - 1];
    if (last && last.takeId === take.id && Math.abs(last.start + last.length / per(take) - bar) < 1e-9) {
      last.length += per(take);
      continue;
    }
    out.push({
      id: `c-${take.id}-${bar}`,
      takeId: take.id,
      start: bar,
      offset: take.offsetMs / 1000 + (bar - take.startBar) * (240 / (take.bpm || bpm)),
      length: per(take),
      fadeIn: 0,
      fadeOut: 0,
    });
  }
  return out;
}

/**
 * Een region neerleggen. Wat eronder lag wordt bijgesneden of in tweeën
 * geknipt, zoals in een DAW de nieuwste opname bovenop komt te liggen.
 * Een vergrendelde region eronder blijft heel (dan liggen ze over elkaar).
 */
export function place(list: Region[], r: Region, rt: RegionTime): Region[] {
  const a = r.start;
  const b = regionEnd(r, rt);
  const out: Region[] = [];
  for (const x of list) {
    if (x.id === r.id) continue;
    const xa = x.start;
    const xb = regionEnd(x, rt);
    if (xb <= a + 1e-9 || xa >= b - 1e-9 || x.locked) {
      out.push(x);
      continue;
    }
    // Het stuk links van de nieuwe region.
    if (xa < a - 1e-9) out.push(fit({ ...x, length: fileSec(rt, x, xa, a), fadeOut: 0 }));
    // Het stuk rechts ervan.
    if (xb > b + 1e-9) {
      const into = fileSec(rt, x, xa, b);
      out.push(fit({ ...x, id: x.id + "-r" + Math.round(b * 1000), start: b, offset: x.offset + into, length: x.length - into, fadeIn: 0 }));
    }
  }
  out.push(fit(r));
  return out.sort((p, q) => p.start - q.start);
}

/** Knippen op een plek. Buiten de region, precies op een rand of vergrendeld: niets. */
export function split(list: Region[], id: string, at: number, rt: RegionTime, newId: string): Region[] {
  const out: Region[] = [];
  for (const x of list) {
    const end = regionEnd(x, rt);
    if (x.id !== id || x.locked || at <= x.start + 1e-9 || at >= end - 1e-9) {
      out.push(x);
      continue;
    }
    const left = fileSec(rt, x, x.start, at);
    out.push(fit({ ...x, length: left, fadeOut: 0 }));
    out.push(fit({ ...x, id: newId, start: at, offset: x.offset + left, length: x.length - left, fadeIn: 0 }));
  }
  return out;
}

/** Hoe lang de korte fades zijn aan de randen die stilte weghalen maakt, in seconden (tegen tikken). */
export const STRIP_FADE = 0.005;

/**
 * Stilte weghalen (strip silence): region `r` opgeknipt in de stukken met geluid. `parts` zijn
 * (van, tot) in seconden in het bestand; wat buiten de region valt telt niet. Het eerste stuk
 * houdt het id, de rest krijgt `newId(i)`. Waar een stuk aan de oude rand ligt blijft die fade,
 * elders een korte (`STRIP_FADE`). Niets gevonden: een lege lijst.
 */
export function keepParts(r: Region, parts: readonly [number, number][], rt: RegionTime, newId: (i: number) => string): Region[] {
  if (r.locked) return [r];
  const a0 = r.offset;
  const b0 = r.offset + r.length;
  const out: Region[] = [];
  for (const [pa, pb] of parts) {
    const a = Math.max(a0, pa);
    const b = Math.min(b0, pb);
    if (b - a < 1e-4) continue;
    const len = b - a;
    out.push(
      fit({
        ...r,
        id: out.length === 0 ? r.id : newId(out.length),
        start: barAfterFile(rt, r, r.start, a - a0),
        offset: a,
        length: len,
        fadeIn: Math.min(len / 2, a - a0 < 1e-9 ? r.fadeIn : STRIP_FADE),
        fadeOut: Math.min(len / 2, b0 - b < 1e-9 ? r.fadeOut : STRIP_FADE),
      }),
    );
  }
  return out;
}

/** Het begin verleggen. Niet voor het begin van het bestand, niet voorbij het eind. */
export function trimStart(r: Region, newStart: number, rt: RegionTime): Region {
  const end = regionEnd(r, rt);
  // Niet korter dan het minimum (gerekend vanaf het eind), niet voor het begin van het bestand.
  const latest = r.elastic ? barAfterFile(rt, r, end, -MIN_LENGTH) : rt.map.constant ? end - MIN_LENGTH / rt.perBar(r) : rt.map.barAfter(end, -MIN_LENGTH / rt.rate(r));
  const earliest = r.elastic ? barAfterFile(rt, r, r.start, -r.offset) : rt.map.constant ? r.start - r.offset / rt.perBar(r) : rt.map.barAfter(r.start, -r.offset / rt.rate(r));
  const start = Math.max(Math.min(newStart, latest), earliest);
  const delta = start >= r.start ? fileSec(rt, r, r.start, start) : -fileSec(rt, r, start, r.start);
  return fit({ ...r, start, offset: r.offset + delta, length: r.length - delta });
}

/** Het eind verleggen. Niet voorbij het eind van het bestand. */
export function trimEnd(r: Region, newEnd: number, rt: RegionTime, sourceSeconds: number): Region {
  const length = Math.min(fileSec(rt, r, r.start, newEnd), Math.max(MIN_LENGTH, sourceSeconds - r.offset));
  return fit({ ...r, length });
}

/** Een region naar een andere plek; wat daar lag wordt bijgesneden. */
export function move(list: Region[], id: string, newStart: number, rt: RegionTime): Region[] {
  const r = list.find((x) => x.id === id);
  if (!r) return list;
  return place(list.filter((x) => x.id !== id), { ...r, start: Math.max(0, newStart) }, rt);
}

export function setFades(r: Region, fadeIn: number, fadeOut: number): Region {
  return fit({ ...r, fadeIn, fadeOut });
}

/**
 * Elastisch aan of uit, zonder dat er iets verschuift: aan krijgt het tempo waarop de region nu
 * klinkt (vanaf dan volgt hij de tellen), uit speelt hem weer op zijn eigen snelheid vanaf
 * hetzelfde begin.
 */
export function setElastic(r: Region, on: boolean, rt: RegionTime): Region {
  if (!on) {
    const rest = { ...r };
    delete rest.elastic;
    return rest;
  }
  if (r.elastic) return r;
  const end = regionEnd(r, rt);
  const bpm = (rt.map.quartersBetween(r.start, end) * 60) / Math.max(MIN_LENGTH, r.length);
  return { ...r, elastic: { bpm: Number.isFinite(bpm) && bpm > 0 ? bpm : rt.map.bpmAt(r.start) } };
}

/**
 * Uitrekken zoals de TCE-trim van Pro Tools: de region van `start` tot `end` (in maten), met
 * hetzelfde stuk van het bestand. Wordt elastisch. Niet verder dan `MIN_STRETCH`/`MAX_STRETCH`
 * van zijn eigen snelheid (dan stopt de rand daar). `fromLeft`: het eind blijft staan.
 */
export function stretchTo(r: Region, start: number, end: number, rt: RegionTime, fromLeft = false): Region {
  const q = rt.map.quartersBetween(start, end);
  const tempo = rt.map.bpmAt(start);
  // Met markers: de lengte zoals hij klinkt (de markers rekken gelijk mee).
  const m = r.elastic?.markers ?? [];
  const len = m.length ? warpOf(m, r.offset + r.length) - warpOf(m, r.offset) : r.length;
  let bpm = (q * 60) / Math.max(MIN_LENGTH, len);
  bpm = Math.max(tempo * MIN_STRETCH, Math.min(tempo * MAX_STRETCH, Number.isFinite(bpm) && bpm > 0 ? bpm : tempo));
  const next = { ...r, start, elastic: { ...r.elastic, bpm } };
  if (!fromLeft) return next;
  // Van links: het eind blijft waar het was, het begin volgt het (begrensde) tempo.
  const qs = rt.map.qAt(end) - (len * bpm) / 60;
  return { ...next, start: Math.max(0, rt.map.barOfQ(qs)) };
}

/** Transponeren in halve tonen (cents als breuk, op een cent afgerond). Nul haalt het weg. */
export function setPitch(r: Region, semitones: number): Region {
  const v = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.round(semitones * 100) / 100));
  if (!v || !Number.isFinite(v)) {
    const rest = { ...r };
    delete rest.pitch;
    return rest;
  }
  return { ...r, pitch: v };
}

/**
 * Voor de motor: waar elk stuk van het bestand op de tijdlijn klinkt, als punten (seconden
 * vanaf het begin van de region, seconde in het bestand). Rechte lijnen ertussen; met een
 * tempo-ramp een punt per zestiende. Leeg als de region gewoon op zijn eigen snelheid speelt.
 */
export function elasticWarp(rt: RegionTime, r: Region): [number, number][] {
  const map = rt.map;
  if (!r.elastic) {
    const rate = rt.rate(r);
    return Math.abs(rate - 1) < 1e-9 ? [] : [[0, r.offset], [r.length / rate, r.offset + r.length]];
  }
  const per = 60 / r.elastic.bpm;
  const q0 = map.qAt(r.start);
  const marked = hasMarkers(r);
  const q1 = marked ? qOfFile(rt, r, r.offset + r.length) : q0 + r.length / per;
  const qs = [q0, q1];
  // Een punt op elke warp-marker binnen de region (daar knikt de lijn).
  if (marked) for (const [f] of r.elastic.markers!) {
    const q = qOfFile(rt, r, f);
    if (q > q0 && q < q1) qs.push(q);
  }
  if (!map.constant) {
    let prev = 0;
    for (const p of map.tempos) {
      const q = map.qAt(p.bar);
      if (q > q0 && q < q1) qs.push(q);
      if (p.ramp) for (let x = Math.ceil(Math.max(prev, q0) * 4) / 4; x < Math.min(q, q1); x += 0.25) if (x > q0) qs.push(x);
      prev = q;
    }
  }
  qs.sort((a, b) => a - b);
  const t0 = map.secOfQ(q0);
  const out: [number, number][] = [];
  qs.forEach((q, i) => {
    if (i === 0 || q - qs[i - 1] > 1e-9) out.push([map.secOfQ(q) - t0, marked ? fileAtQ(rt, r, q) : r.offset + (q - q0) * per]);
  });
  return out;
}

/** Op het raster leggen. Raster in maten (0,25 is een kwartnoot, ook in 6/8); nul is vrij. */
export function snap(pos: number, grid: number, map: TimeMap): number {
  return map.snap(pos, grid);
}

/** De versterking op een moment binnen de region (0 tot 1), door de fades. */
export function fadeGainAt(r: Region, t: number): number {
  if (t < 0 || t > r.length) return 0;
  return fadeEnv(r, t);
}

/** Volume van een region in decibel, tussen niets (-100) en +12. */
export function setGain(r: Region, db: number): Region {
  const v = Math.max(-100, Math.min(12, Math.round(db * 10) / 10));
  return { ...r, gainDb: v === 0 ? undefined : v };
}

/** De region die direct voor deze ligt op hetzelfde spoor (rakend of al in een crossfade). */
export function leftNeighbour(list: Region[], r: Region, rt: RegionTime): Region | null {
  let best: Region | null = null;
  for (const x of list) {
    if (x.id === r.id || x.start >= r.start) continue;
    const end = regionEnd(x, rt);
    if (end < r.start - 1e-6) continue;
    if (!best || x.start > best.start) best = x;
  }
  return best;
}

/**
 * Een crossfade tussen een region en die ervoor, `seconds` lang. De linker loopt
 * door voorbij de naad en de rechter begint eerder, allebei met een fade over
 * het stuk dat ze delen. Heeft één kant geen geluid meer om te lenen (de take
 * begint precies op de naad), dan neemt de andere kant het hele stuk. Nul
 * seconden haalt de crossfade weer weg. `sourceSeconds` geeft per take hoe
 * lang het bestand is.
 */
export function crossfade(
  list: Region[],
  rightId: string,
  seconds: number,
  rt: RegionTime,
  sourceSeconds: (takeId: string) => number,
  kind: XfadeKind = "gain",
): Region[] {
  const right = list.find((x) => x.id === rightId);
  if (!right) return list;
  const left = leftNeighbour(list, right, rt);
  if (!left) return list;
  // De naad: waar ze elkaar raken, of het midden van een bestaande crossfade.
  const leftEnd = regionEnd(left, rt);
  const seam = leftEnd > right.start + 1e-9 ? (right.start + leftEnd) / 2 : right.start;
  // Eerst terug naar een naad zonder overlap.
  const intoR = fileSec(rt, right, right.start, seam);
  const l0 = { ...left, length: fileSec(rt, left, left.start, seam), fadeOut: 0 };
  const r0 = { ...right, start: seam, offset: right.offset + intoR, length: right.length - intoR, fadeIn: 0 };
  let l1 = l0;
  let r1 = r0;
  if (seconds > 0) {
    const roomL = Math.max(0, sourceSeconds(left.takeId) - (l0.offset + l0.length));
    const roomR = Math.max(0, r0.offset);
    let extL = Math.min(seconds / 2, roomL);
    let extR = Math.min(seconds / 2, roomR);
    // Wat de ene kant niet kan, neemt de andere over.
    extL = Math.min(roomL, extL + (seconds / 2 - extR));
    extR = Math.min(roomR, extR + (seconds / 2 - Math.min(seconds / 2, roomL)));
    // Het gedeelde stuk loopt van `a` tot `b` op de tijdlijn; met tape-stand is dat
    // per kant een ander stuk van het bestand (zonder zijn het extL + extR seconden).
    const b = barAfterFile(rt, l0, seam, extL);
    const a = barAfterFile(rt, r0, seam, -extR);
    const same = rt.rate(left) === rt.rate(right) && rt.perBar(left) === rt.perBar(right) && left.elastic?.bpm === right.elastic?.bpm && !hasMarkers(left) && !hasMarkers(right);
    l1 = fit({ ...l0, length: l0.length + extL, fadeOut: same ? extL + extR : fileSec(rt, left, a, b) });
    r1 = fit({ ...r0, start: a, offset: r0.offset - extR, length: r0.length + extR, fadeIn: same ? extL + extR : fileSec(rt, right, a, b) });
  }
  // De vorm: gelijk vermogen (sinus en cosinus) of gelijke versterking (recht); zonder crossfade geen vorm.
  const shape = seconds > 0 ? xfadeShape(kind) : undefined;
  delete l1.fadeOutShape;
  delete r1.fadeInShape;
  if (shape) {
    l1.fadeOutShape = shape;
    r1.fadeInShape = shape;
  }
  return list.map((x) => (x.id === left.id ? l1 : x.id === right.id ? r1 : x));
}

/** Welke crossfade-soort deze region met die ervoor heeft (gelijk vermogen als beide kanten zo zijn). */
export function xfadeKindOf(left: Region, right: Region): XfadeKind {
  return left.fadeOutShape?.kind === "eqp" && right.fadeInShape?.kind === "eqp" ? "power" : "gain";
}

/**
 * Neerleggen zoals `place`, maar wat de region overlapte krijgt een crossfade van `seconds`
 * in plaats van een harde naad (automatische crossfade, zoals REAPER en Logic). Alleen naden
 * die door deze neerlegging ontstaan; een vergrendelde region eronder telt niet mee.
 */
export function placeWithXfade(
  list: Region[],
  r: Region,
  rt: RegionTime,
  seconds: number,
  sourceSeconds: (takeId: string) => number,
  kind: XfadeKind,
): Region[] {
  const others = list.filter((x) => x.id !== r.id);
  const a = r.start;
  const b = regionEnd(r, rt);
  const hitL = others.some((x) => !x.locked && !x.mute && x.start < a - 1e-9 && regionEnd(x, rt) > a + 1e-9);
  const hitR = others.some((x) => !x.locked && !x.mute && x.start < b - 1e-9 && regionEnd(x, rt) > b + 1e-9);
  let out = place(others, r, rt);
  if (hitL) out = crossfade(out, r.id, seconds, rt, sourceSeconds, kind);
  if (hitR) {
    const end = regionEnd(out.find((x) => x.id === r.id) ?? r, rt);
    const right = out.find((x) => x.id !== r.id && !x.locked && Math.abs(x.start - end) < 1e-6);
    if (right) out = crossfade(out, right.id, seconds, rt, sourceSeconds, kind);
  }
  return out;
}

/**
 * Waar het laatste geluid van het stuk ophoudt (regions en drumblokken van bestaande
 * sporen), in maten. Daarna is het stil.
 */
export function contentEnd(d: SongData, takes: readonly Take[] = []): number {
  const rt = regionTime(d, takes);
  const ids = new Set(tracksOf(d).map((t) => t.id));
  let end = 0;
  for (const [id, list] of Object.entries(d.regions ?? {})) if (ids.has(id)) for (const r of list) end = Math.max(end, regionEnd(r, rt));
  for (const [id, list] of [...Object.entries(d.drumClips ?? {}), ...Object.entries(d.midiClips ?? {})]) if (ids.has(id)) for (const c of list) end = Math.max(end, c.start + c.bars);
  return end;
}

/**
 * Het stuk groeit mee met wat erin staat, zoals in elke DAW: komt een region of
 * drumblok voorbij het eind, dan krijgt het laatste deel lege maten erbij. Krimpen
 * doet het nooit vanzelf (daar kunnen akkoorden of tekst in staan).
 */
export function growToFit(d: SongData, takes: readonly Take[] = []): boolean {
  const need = Math.ceil(contentEnd(d, takes) - 1e-6);
  const have = totalBars(d);
  const last = d.sections[d.sections.length - 1];
  if (need <= have || !last) return false;
  for (let i = have; i < need; i++) last.bars.push({ chord: "" });
  return true;
}
