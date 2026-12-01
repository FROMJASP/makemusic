// Regions, zoals in Pro Tools: een stuk uit een opname op een plek op de
// tijdlijn. Knippen, bijsnijden, verschuiven en fades veranderen alleen deze
// gegevens; het geluid zelf blijft onaangeraakt. Geen browser, geen React: het
// rekenwerk staat in scripts/verify-theory.ts.
//
// Een region staat op de tijdlijn in maten (`start`), en neemt uit zijn take
// `length` seconden vanaf `offset` seconden in het bestand. Het geluid wordt
// niet opgerekt: een seconde in het bestand is een seconde op de tijdlijn, en
// hoeveel maten dat is hangt van het tempo van het stuk af.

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

export function regionEnd(r: Region, bpm: number): number {
  return r.start + r.length / barSec(bpm);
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
  const comp = compForTrack(song, takes, trackId, firstTrackId);
  const mine = takes.filter((t) => trackOfTake(t, firstTrackId) === trackId);
  const out: Region[] = [];
  const bars = Object.keys(comp).map(Number).sort((a, b) => a - b);
  for (const bar of bars) {
    const take = mine.find((t) => t.id === comp[String(bar)]);
    if (!take) continue;
    const last = out[out.length - 1];
    if (last && last.takeId === take.id && Math.abs(regionEnd(last, bpm) - bar) < 1e-9) {
      last.length += barSec(bpm);
      continue;
    }
    out.push({
      id: `c-${take.id}-${bar}`,
      takeId: take.id,
      start: bar,
      offset: take.offsetMs / 1000 + (bar - take.startBar) * barSec(take.bpm || bpm),
      length: barSec(bpm),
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
export function place(list: Region[], r: Region, bpm: number): Region[] {
  const s = barSec(bpm);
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
export function split(list: Region[], id: string, at: number, bpm: number, newId: string): Region[] {
  const s = barSec(bpm);
  const out: Region[] = [];
  for (const x of list) {
    const end = regionEnd(x, bpm);
    if (x.id !== id || at <= x.start + 1e-9 || at >= end - 1e-9) {
      out.push(x);
      continue;
    }
    const left = (at - x.start) * s;
    out.push(fit({ ...x, length: left, fadeOut: 0 }));
    out.push(fit({ ...x, id: newId, start: at, offset: x.offset + left, length: x.length - left, fadeIn: 0 }));
  }
  return out;
}

/** Het begin verleggen. Niet voor het begin van het bestand, niet voorbij het eind. */
export function trimStart(r: Region, newStart: number, bpm: number): Region {
  const s = barSec(bpm);
  const end = regionEnd(r, bpm);
  let start = Math.min(newStart, end - MIN_LENGTH / s);
  // Verder naar links dan het bestand begint kan niet.
  start = Math.max(start, r.start - r.offset / s);
  const delta = (start - r.start) * s;
  return fit({ ...r, start, offset: r.offset + delta, length: r.length - delta });
}

/** Het eind verleggen. Niet voorbij het eind van het bestand. */
export function trimEnd(r: Region, newEnd: number, bpm: number, sourceSeconds: number): Region {
  const s = barSec(bpm);
  const length = Math.min((newEnd - r.start) * s, Math.max(MIN_LENGTH, sourceSeconds - r.offset));
  return fit({ ...r, length });
}

/** Een region naar een andere plek; wat daar lag wordt bijgesneden. */
export function move(list: Region[], id: string, newStart: number, bpm: number): Region[] {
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
export function leftNeighbour(list: Region[], r: Region, bpm: number): Region | null {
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
  bpm: number,
  sourceSeconds: (takeId: string) => number,
): Region[] {
  const s = barSec(bpm);
  const right = list.find((x) => x.id === rightId);
  if (!right) return list;
  const left = leftNeighbour(list, right, bpm);
  if (!left) return list;
  // De naad: waar ze elkaar raken, of het midden van een bestaande crossfade.
  const leftEnd = regionEnd(left, bpm);
  const seam = leftEnd > right.start + 1e-9 ? (right.start + leftEnd) / 2 : right.start;
  // Eerst terug naar een naad zonder overlap.
  const l0 = { ...left, length: (seam - left.start) * s, fadeOut: 0 };
  const r0 = { ...right, start: seam, offset: right.offset + (seam - right.start) * s, length: right.length - (seam - right.start) * s, fadeIn: 0 };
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
    const overlap = extL + extR;
    l1 = fit({ ...l0, length: l0.length + extL, fadeOut: overlap });
    r1 = fit({ ...r0, start: seam - extR / s, offset: r0.offset - extR, length: r0.length + extR, fadeIn: overlap });
  }
  return list.map((x) => (x.id === left.id ? l1 : x.id === right.id ? r1 : x));
}

/**
 * Waar het laatste geluid van het stuk ophoudt (regions en drumblokken van bestaande
 * sporen), in maten. Daarna is het stil.
 */
export function contentEnd(d: SongData): number {
  const bpm = d.bpm ?? 92;
  const ids = new Set(tracksOf(d).map((t) => t.id));
  let end = 0;
  for (const [id, list] of Object.entries(d.regions ?? {})) if (ids.has(id)) for (const r of list) end = Math.max(end, regionEnd(r, bpm));
  for (const [id, list] of Object.entries(d.drumClips ?? {})) if (ids.has(id)) for (const c of list) end = Math.max(end, c.start + c.bars);
  return end;
}

/**
 * Het stuk groeit mee met wat erin staat, zoals in elke DAW: komt een region of
 * drumblok voorbij het eind, dan krijgt het laatste deel lege maten erbij. Krimpen
 * doet het nooit vanzelf (daar kunnen akkoorden of tekst in staan).
 */
export function growToFit(d: SongData): boolean {
  const need = Math.ceil(contentEnd(d) - 1e-6);
  const have = totalBars(d);
  const last = d.sections[d.sections.length - 1];
  if (need <= have || !last) return false;
  for (let i = have; i < need; i++) last.bars.push({ chord: "" });
  return true;
}
