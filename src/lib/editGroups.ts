// Bewerkgroepen (stap 6 van docs/regions-ux.md): een groep (de bus) kan ook "samen bewerken". Kies je een region of
// blok op een lid, dan zijn de stukken op de andere leden die in dezelfde tijd liggen meegekozen; verplaatsen,
// bijsnijden, fades, knippen, nudge, weghalen en kwantiseren gaan dan op allemaal tegelijk, fasevast. Geen React;
// het rekenwerk staat in scripts/verify-editgroups.ts.

/** Een stuk op een spoor: sleutel (`r:spoor:id` of `c:spoor:id`), spoor, begin en eind in maten. */
export interface Span {
  key: string;
  track: string;
  start: number;
  end: number;
}

const EPS = 1e-6;

/**
 * De stukken die met `item` meegaan: op de andere sporen van dezelfde bewerkgroep, en die in de tijd overlappen.
 * `groupOf` geeft per spoor de bewerkgroep (een groep met "samen bewerken" aan), of null.
 */
export function partnersOf(item: Span, spans: Span[], groupOf: (track: string) => string | null): string[] {
  const g = groupOf(item.track);
  if (!g) return [];
  return spans
    .filter((s) => s.key !== item.key && s.track !== item.track && groupOf(s.track) === g && s.start < item.end - EPS && s.end > item.start + EPS)
    .map((s) => s.key);
}

/**
 * Een rand van een stuk is verzet (`from` naar `to`, in maten): de meegekozen stukken krijgen dezelfde rand, maar
 * alleen als die rand bij hen binnen of op het stuk valt (een partner die al korter is groeit niet mee voorbij zijn
 * eigen eind). Geeft de nieuwe rand per partner, of null als hij blijft.
 */
export function edgeFor(edge: "start" | "end", to: number, partner: { start: number; end: number }): number | null {
  if (edge === "start") return to < partner.end - EPS ? to : null;
  return to > partner.start + EPS ? to : null;
}

/**
 * Een fade op een partner, fasevast (alles in seconden op de tijdlijn): een fade-in eindigt waar die van de bron eindigt
 * (`edge` = begin plus fade-in van de bron), een fade-out begint waar die van de bron begint (`edge` = eind min fade-out).
 * Geeft de lengte voor de partner, begrensd op zijn lengte; null als die plek niet in de partner valt.
 */
export function fadeFor(mode: "fadeIn" | "fadeOut", edge: number, partner: { start: number; end: number }): number | null {
  const len = partner.end - partner.start;
  if (len <= 0) return null;
  const v = mode === "fadeIn" ? edge - partner.start : partner.end - edge;
  if (v < -EPS || v > len + EPS) return null;
  return Math.max(0, Math.min(len, v));
}
