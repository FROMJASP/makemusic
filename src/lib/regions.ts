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
// Tape-stand (`SongData.tape`): dan speelt een region zoals een bandrecorder met
// varispeed, met snelheid `tempo van het stuk / tempo van de opname`. Sneller is
// ook hoger. `offset`, `length` en de fades blijven seconden in het bestand; de
// region blijft op zijn maten staan. Daarom rekent alles hier met een "tempo per
// region" (`BpmOf`): zonder tape-stand het tempo van het stuk (precies zoals
// altijd), met tape-stand het tempo waarop de take is opgenomen.

import type { Take } from "@/db/schema";
import { totalBars, tracksOf, type SongData } from "./song";
import { compForTrack, trackOfTake } from "./timeline";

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
  /** Eigen volume van deze region, in decibel. */
  gainDb?: number;
}

/** Korter dan dit wordt een region niet; anders verdwijnt hij onder je muis. */
export const MIN_LENGTH = 0.05;

export const barSec = (bpm: number) => 240 / bpm;

/** Het tempo waarmee een region rekent: een getal voor allemaal, of per region. */
export type BpmOf = number | ((r: Region) => number);
export const bpmFor = (b: BpmOf, r: Region) => (typeof b === "number" ? b : b(r));
/** Seconden in het bestand per maat op de tijdlijn, voor deze region. */
const secOf = (b: BpmOf, r: Region) => barSec(bpmFor(b, r));

/** Snelheid van tape: niet trager dan een kwart, niet sneller dan vier keer. */
export const MIN_RATE = 0.25;
export const MAX_RATE = 4;

/**
 * Het tempo per region van een stuk. Zonder tape-stand gewoon het tempo van het
 * stuk; met tape-stand het tempo waarop de take is opgenomen, zodat de region op
 * zijn maten blijft en sneller of trager speelt.
 */
export function regionBpm(song: SongData, takes: readonly Take[]): BpmOf {
  const bpm = song.bpm ?? 92;
  if (!song.tape) return bpm;
  const byId = new Map(takes.map((t) => [t.id, t.bpm]));
  return (r: Region) => {
    const tb = byId.get(r.takeId);
    if (!tb || !(tb > 0)) return bpm;
    // Binnen de grenzen van de snelheid.
    return Math.max(bpm / MAX_RATE, Math.min(bpm / MIN_RATE, tb));
  };
}

/** De afspeelsnelheid van een region: 1 is zoals opgenomen, 2 is twee keer zo snel (en een octaaf hoger). */
export function regionRate(songBpm: number, b: BpmOf, r: Region): number {
  return songBpm / bpmFor(b, r);
}

/** Een functie die per region zijn snelheid geeft, voor afspelen en exporteren. */
export function rateOf(song: SongData, takes: readonly Take[]): (r: Region) => number {
  const bpm = song.bpm ?? 92;
  const b = regionBpm(song, takes);
  return (r) => regionRate(bpm, b, r);
}

export function regionEnd(r: Region, bpm: BpmOf): number {
  return r.start + r.length / secOf(bpm, r);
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
export function regionsOf(song: SongData, takes: Take[], trackId: string, firstTrackId: string): Region[] {
  const own = song.regions?.[trackId];
  if (own) return own;
  const bpm = song.bpm ?? 92;
  // Met tape-stand rekent een maat met het tempo van de opname.
  const rb = (t: Take) => (song.tape && t.bpm > 0 ? t.bpm : bpm);
  const comp = compForTrack(song, takes, trackId, firstTrackId);
  const mine = takes.filter((t) => trackOfTake(t, firstTrackId) === trackId);
  const out: Region[] = [];
  const bars = Object.keys(comp).map(Number).sort((a, b) => a - b);
  for (const bar of bars) {
    const take = mine.find((t) => t.id === comp[String(bar)]);
    if (!take) continue;
    const last = out[out.length - 1];
    if (last && last.takeId === take.id && Math.abs(regionEnd(last, rb(take)) - bar) < 1e-9) {
      last.length += barSec(rb(take));
      continue;
    }
    out.push({
      id: `c-${take.id}-${bar}`,
      takeId: take.id,
      start: bar,
      offset: take.offsetMs / 1000 + (bar - take.startBar) * barSec(take.bpm || bpm),
      length: barSec(rb(take)),
      fadeIn: 0,
      fadeOut: 0,
    });
  }
  return out;
}

/**
 * Een region neerleggen. Wat eronder lag wordt bijgesneden of in tweeën
 * geknipt, zoals in een DAW de nieuwste opname bovenop komt te liggen.
 */
export function place(list: Region[], r: Region, bpm: BpmOf): Region[] {
  const a = r.start;
  const b = regionEnd(r, bpm);
  const out: Region[] = [];
  for (const x of list) {
    if (x.id === r.id) continue;
    const xa = x.start;
    const xb = regionEnd(x, bpm);
    if (xb <= a + 1e-9 || xa >= b - 1e-9) {
      out.push(x);
      continue;
    }
    const s = secOf(bpm, x);
    // Het stuk links van de nieuwe region.
    if (xa < a - 1e-9) out.push(fit({ ...x, length: (a - xa) * s, fadeOut: 0 }));
    // Het stuk rechts ervan.
    if (xb > b + 1e-9) {
      out.push(fit({ ...x, id: x.id + "-r" + Math.round(b * 1000), start: b, offset: x.offset + (b - xa) * s, length: (xb - b) * s, fadeIn: 0 }));
    }
  }
  out.push(fit(r));
  return out.sort((p, q) => p.start - q.start);
}

/** Knippen op een plek. Buiten de region of precies op een rand: niets. */
export function split(list: Region[], id: string, at: number, bpm: BpmOf, newId: string): Region[] {
  const out: Region[] = [];
  for (const x of list) {
    const end = regionEnd(x, bpm);
    if (x.id !== id || at <= x.start + 1e-9 || at >= end - 1e-9) {
      out.push(x);
      continue;
    }
    const s = secOf(bpm, x);
    const left = (at - x.start) * s;
    out.push(fit({ ...x, length: left, fadeOut: 0 }));
    out.push(fit({ ...x, id: newId, start: at, offset: x.offset + left, length: x.length - left, fadeIn: 0 }));
  }
  return out;
}

/** Het begin verleggen. Niet voor het begin van het bestand, niet voorbij het eind. */
export function trimStart(r: Region, newStart: number, bpm: BpmOf): Region {
  const s = secOf(bpm, r);
  const end = regionEnd(r, bpm);
  let start = Math.min(newStart, end - MIN_LENGTH / s);
  // Verder naar links dan het bestand begint kan niet.
  start = Math.max(start, r.start - r.offset / s);
  const delta = (start - r.start) * s;
  return fit({ ...r, start, offset: r.offset + delta, length: r.length - delta });
}

/** Het eind verleggen. Niet voorbij het eind van het bestand. */
export function trimEnd(r: Region, newEnd: number, bpm: BpmOf, sourceSeconds: number): Region {
  const s = secOf(bpm, r);
  const length = Math.min((newEnd - r.start) * s, Math.max(MIN_LENGTH, sourceSeconds - r.offset));
  return fit({ ...r, length });
}

/** Een region naar een andere plek; wat daar lag wordt bijgesneden. */
export function move(list: Region[], id: string, newStart: number, bpm: BpmOf): Region[] {
  const r = list.find((x) => x.id === id);
  if (!r) return list;
  return place(list.filter((x) => x.id !== id), { ...r, start: Math.max(0, newStart) }, bpm);
}

export function setFades(r: Region, fadeIn: number, fadeOut: number): Region {
  return fit({ ...r, fadeIn, fadeOut });
}

/** Op het raster leggen. Raster in maten; nul is vrij. */
export function snap(pos: number, grid: number): number {
  if (!grid) return Math.max(0, pos);
  return Math.max(0, Math.round(pos / grid) * grid);
}

/** De versterking op een moment binnen de region (0 tot 1), door de fades. */
export function fadeGainAt(r: Region, t: number): number {
  if (t < 0 || t > r.length) return 0;
  let g = 1;
  if (r.fadeIn > 0 && t < r.fadeIn) g = Math.min(g, t / r.fadeIn);
  if (r.fadeOut > 0 && t > r.length - r.fadeOut) g = Math.min(g, (r.length - t) / r.fadeOut);
  return g;
}

/** Volume van een region in decibel, tussen niets (-100) en +12. */
export function setGain(r: Region, db: number): Region {
  const v = Math.max(-100, Math.min(12, Math.round(db * 10) / 10));
  return { ...r, gainDb: v === 0 ? undefined : v };
}

/** De region die direct voor deze ligt op hetzelfde spoor (rakend of al in een crossfade). */
export function leftNeighbour(list: Region[], r: Region, bpm: BpmOf): Region | null {
  let best: Region | null = null;
  for (const x of list) {
    if (x.id === r.id || x.start >= r.start) continue;
    const end = regionEnd(x, bpm);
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
  bpm: BpmOf,
  sourceSeconds: (takeId: string) => number,
): Region[] {
  const right = list.find((x) => x.id === rightId);
  if (!right) return list;
  const left = leftNeighbour(list, right, bpm);
  if (!left) return list;
  // Seconden in het bestand per maat, per kant (met tape-stand kunnen die verschillen).
  const sl = secOf(bpm, left);
  const sr = secOf(bpm, right);
  // De naad: waar ze elkaar raken, of het midden van een bestaande crossfade.
  const leftEnd = regionEnd(left, bpm);
  const seam = leftEnd > right.start + 1e-9 ? (right.start + leftEnd) / 2 : right.start;
  // Eerst terug naar een naad zonder overlap.
  const l0 = { ...left, length: (seam - left.start) * sl, fadeOut: 0 };
  const r0 = { ...right, start: seam, offset: right.offset + (seam - right.start) * sr, length: right.length - (seam - right.start) * sr, fadeIn: 0 };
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
    // Het gedeelde stuk in maten; met tape-stand is dat per kant een ander stuk
    // van het bestand (zonder tape-stand zijn sl en sr gelijk en is dit extL + extR).
    const overlapBars = extL / sl + extR / sr;
    const same = sl === sr;
    l1 = fit({ ...l0, length: l0.length + extL, fadeOut: same ? extL + extR : overlapBars * sl });
    r1 = fit({ ...r0, start: seam - extR / sr, offset: r0.offset - extR, length: r0.length + extR, fadeIn: same ? extL + extR : overlapBars * sr });
  }
  return list.map((x) => (x.id === left.id ? l1 : x.id === right.id ? r1 : x));
}

/**
 * Waar het laatste geluid van het stuk ophoudt (regions en drumblokken van bestaande
 * sporen), in maten. Daarna is het stil.
 */
export function contentEnd(d: SongData, takes: readonly Take[] = []): number {
  const bpm = regionBpm(d, takes);
  const ids = new Set(tracksOf(d).map((t) => t.id));
  let end = 0;
  for (const [id, list] of Object.entries(d.regions ?? {})) if (ids.has(id)) for (const r of list) end = Math.max(end, regionEnd(r, bpm));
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
