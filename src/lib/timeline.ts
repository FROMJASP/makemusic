// Rekenwerk voor de tijdlijn van de studio: waar je bent in maten, tellen en
// ticks, hoe laat dat is, en welke opname er per spoor per maat klinkt.
// Geen browser, geen React: zo is het met gewone controles na te rekenen.

import type { Take } from "@/db/schema";
import type { SongData } from "./song";

/** Zoals Pro Tools: 960 ticks per tel. */
export const TICKS_PER_BEAT = 960;
export const BEATS_PER_BAR = 4;

export function barSeconds(bpm: number, beatsPerBar = BEATS_PER_BAR): number {
  return (beatsPerBar * 60) / bpm;
}

/**
 * Een plek in het stuk, in maten vanaf nul (2,5 is halverwege de derde maat),
 * als teller zoals een DAW hem toont: maat | tel | tick, allemaal vanaf één
 * behalve de ticks.
 */
export function barsBeatsTicks(posBars: number, beatsPerBar = BEATS_PER_BAR): { bar: number; beat: number; tick: number } {
  const p = Math.max(0, posBars);
  // Een heel klein beetje speling, anders wordt 3,0 door afronding 2,999 en
  // staat er maat 3, tel 4, tick 959.
  const eps = 1e-9;
  const bar = Math.floor(p + eps);
  const inBeats = (p - bar) * beatsPerBar;
  const beat = Math.floor(inBeats + eps);
  const tick = Math.floor((inBeats - beat) * TICKS_PER_BEAT + eps);
  return { bar: bar + 1, beat: Math.min(beat, beatsPerBar - 1) + 1, tick: Math.min(tick, TICKS_PER_BEAT - 1) };
}

export function formatBbt(posBars: number, beatsPerBar = BEATS_PER_BAR): string {
  const { bar, beat, tick } = barsBeatsTicks(posBars, beatsPerBar);
  return `${bar}| ${beat}| ${String(tick).padStart(3, "0")}`;
}

/** Minuten:seconden.milliseconden voor een plek in maten. */
export function formatMinSec(posBars: number, bpm: number, beatsPerBar = BEATS_PER_BAR): string {
  const totalMs = Math.max(0, Math.round(posBars * barSeconds(bpm, beatsPerBar) * 1000));
  const m = Math.floor(totalMs / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${m}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

/** Een lengte in maten als teller: 8 maten is 8| 0| 000. */
export function formatLength(bars: number, beatsPerBar = BEATS_PER_BAR): string {
  const b = Math.max(0, bars);
  const whole = Math.floor(b + 1e-9);
  const inBeats = (b - whole) * beatsPerBar;
  const beat = Math.floor(inBeats + 1e-9);
  const tick = Math.floor((inBeats - beat) * TICKS_PER_BEAT + 1e-9);
  return `${whole}| ${beat}| ${String(tick).padStart(3, "0")}`;
}

/** Welk spoor een opname hoort; oude opnames zonder spoor horen bij het eerste. */
export function trackOfTake(take: Take, firstTrackId: string): string {
  return take.trackId || firstTrackId;
}

/**
 * Per spoor: welke opname klinkt er in welke maat. Nieuwe stukken bewaren dat
 * per spoor (`compByTrack`). Oudere stukken hebben één lijst voor het hele
 * stuk; daar telt een keuze voor het spoor waar die opname op staat, zodat het
 * er na het openen precies zo uitziet als ervoor.
 */
export function compForTrack(
  song: SongData,
  takes: Take[],
  trackId: string,
  firstTrackId: string,
): Record<string, string> {
  const own = song.compByTrack?.[trackId];
  if (own) return own;
  const out: Record<string, string> = {};
  const onTrack = new Set(takes.filter((t) => trackOfTake(t, firstTrackId) === trackId).map((t) => t.id));
  for (const [bar, id] of Object.entries(song.comp ?? {})) if (onTrack.has(id)) out[bar] = id;
  return out;
}
