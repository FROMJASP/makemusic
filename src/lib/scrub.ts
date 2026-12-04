// Scrubben (stap 9d van docs/regions-ux.md): slepen met de scrub-toetsen (mouseMods.ts) laat horen wat onder de muis
// ligt, zoals Scrub in Pro Tools en Logic. De motor speelt steeds een kort stukje vanaf de muis (`engine_play_range` met
// een eind), dus alles klinkt zoals bij afspelen: effecten, plug-ins, automation. Geen React: na te rekenen in
// scripts/verify-scrub.ts.

/** Kortste en langste stukje, in seconden. Sneller slepen geeft kortere stukjes, zodat het geluid de muis bijhoudt. */
export const SCRUB_MIN = 0.04;
export const SCRUB_MAX = 0.12;
/** Zo vaak hooguit een nieuw stukje (ms). */
export const SCRUB_EVERY = 35;

/**
 * Hoe lang het volgende stukje duurt: de tijd tussen twee bewegingen, begrensd; stilstaan (dt groot) geeft het langste.
 * `dt` in ms.
 */
export function snippetSeconds(dtMs: number): number {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return SCRUB_MAX;
  return Math.max(SCRUB_MIN, Math.min(SCRUB_MAX, (dtMs * 1.5) / 1000));
}

/** Of een beweging een nieuw stukje waard is: lang genoeg geleden en echt verschoven (plek op de tijdlijn, in maten). */
export function shouldPlay(lastMs: number, nowMs: number, lastSec: number | null, sec: number): boolean {
  if (lastSec === null) return true;
  if (nowMs - lastMs < SCRUB_EVERY) return false;
  return Math.abs(sec - lastSec) > 0.002;
}

/** Zoveel mix rekent de motor vooruit rond de muis (seconden ervoor en erna) voor de leeskop (vanaf app 0.129.0). */
export const SCRUB_SPAN = 6;
/** Komt de muis zo dicht bij de rand van wat klaarstaat (seconden), dan een nieuw stuk rond de muis. */
export const SCRUB_MARGIN = 1.5;

/** Het stuk rond seconde `sec` in monsters, nooit voor nul. */
export function scrubSpan(sec: number, sr: number): [number, number] {
  const a = Math.max(0, Math.round((sec - SCRUB_SPAN) * sr));
  return [a, Math.round((Math.max(0, sec) + SCRUB_SPAN) * sr)];
}

/** Of de leeskop op monster `frame` een nieuw stuk nodig heeft (te dicht bij een rand; het begin van het stuk telt niet). */
export function scrubNeedsMore(frame: number, from: number, to: number, sr: number): boolean {
  const m = SCRUB_MARGIN * sr;
  return frame > to - m || (from > 0 && frame < from + m);
}

/** Het stukje in monsters vanaf seconde `sec`. */
export function snippetFrames(sec: number, seconds: number, sr: number): [number, number] {
  const a = Math.max(0, Math.round(sec * sr));
  return [a, a + Math.max(1, Math.round(seconds * sr))];
}
