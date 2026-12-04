// Afdrukken (stap 8 van docs/notatie.md): maten verdelen over systemen (regels). Geen React; ScoreEditor.tsx gebruikt
// dezelfde maatbreedtes, ScorePrint.tsx zet de systemen neer en de printfunctie verdeelt ze over pagina's (een systeem
// breekt nooit). Controles met de hand uitgeschreven in scripts/verify-pages.ts.
//
// Een maat is vaste ruimte (sleutel, voortekening en maatsoort waar die staan, ruimte na de maatstreep en voor de
// volgende) plus zijn lengte maal de ruimte per kwartnoot. Aan het begin van elk systeem staan sleutel en voortekening
// opnieuw, de maatsoort alleen waar hij verandert. Een systeem neemt maten zolang ze op hun gewone breedte passen en
// wordt dan uitgevuld tot de hele regel; het laatste systeem alleen als het al voor driekwart vol is.

/** Breedtes in notenbalkruimtes (de afstand tussen twee lijnen). */
export const BAR_SPACE = { clef: 3.4, keyPer: 1.1, keyPad: 0.8, meter: 2.6, pre: 2.4, post: 0.6 };

export interface BarFixedIn {
  /** Eerste maat van een systeem (of van het stuk): sleutel en voortekening. */
  start: boolean;
  /** Aantal voortekens in de voortekening. */
  sig: number;
  /** De voortekening verandert hier (of het is de eerste maat van het stuk). */
  keyNew: boolean;
  /** De maatsoort verandert hier (of het is de eerste maat van het stuk). */
  meterNew: boolean;
}

/** De vaste ruimte van een maat: `pre` voor de eerste noot (na de maatstreep), `fixed` alles samen. */
export function barFixed(b: BarFixedIn, sp: number): { clefW: number; keyW: number; pre: number; fixed: number } {
  const clefW = b.start ? BAR_SPACE.clef * sp : 0;
  const showKey = b.start || b.keyNew;
  const keyW = showKey && b.sig ? b.sig * BAR_SPACE.keyPer * sp + BAR_SPACE.keyPad * sp : 0;
  const meterW = b.meterNew ? BAR_SPACE.meter * sp : 0;
  const pre = clefW + keyW + meterW + BAR_SPACE.pre * sp;
  return { clefW, keyW, pre, fixed: pre + BAR_SPACE.post * sp };
}

export interface BarIn {
  /** Lengte in kwartnoten. */
  len: number;
  sig: number;
  keyNew: boolean;
  meterNew: boolean;
}

export interface System {
  /** Maten `from` tot (niet met) `to`. */
  from: number;
  to: number;
  /** Ruimte per kwartnoot in dit systeem. */
  ppq: number;
}

/** De maten over systemen van breedte `width`, met gewone ruimte `ppq` per kwartnoot. */
export function breakSystems(bars: BarIn[], width: number, ppq: number, sp: number): System[] {
  const out: System[] = [];
  let s = 0;
  while (s < bars.length) {
    let used = 0;
    let fixed = 0;
    let len = 0;
    let e = s;
    while (e < bars.length) {
      const f = barFixed({ start: e === s, sig: bars[e].sig, keyNew: bars[e].keyNew, meterNew: bars[e].meterNew }, sp).fixed;
      const w = f + bars[e].len * ppq;
      if (e > s && used + w > width + 1e-6) break;
      used += w;
      fixed += f;
      len += bars[e].len;
      e++;
    }
    const last = e >= bars.length;
    const fill = (width - fixed) / len;
    out.push({ from: s, to: e, ppq: last && used < width * 0.75 ? ppq : fill });
    s = e;
  }
  return out;
}

/** De ruimte per kwartnoot op papier: genoeg voor de kortste noot (een kop is 1,18 ruimte breed), tussen 36 en 120. */
export function printPpq(shortest: number, sp: number): number {
  return Math.max(36, Math.min(120, (2.2 * sp) / Math.max(shortest, 1 / 32)));
}

export interface PageItem {
  /** Hoogte in CSS-pixels, met de ruimte eronder. */
  h: number;
  /** Begint een nieuwe pagina (een nieuwe partij). */
  newPage?: boolean;
  /** Blijft bij het volgende blok (een titel of partijnaam onderaan een pagina gaat mee naar de volgende). */
  keepNext?: boolean;
}

/** Blokken over pagina's van hoogte `pageH`: per pagina de nummers van de blokken. Een blok breekt nooit; een blok dat
 *  hoger is dan een pagina krijgt er een voor zich alleen. */
export function paginate(items: PageItem[], pageH: number): number[][] {
  const pages: number[][] = [];
  let cur: number[] = [];
  let used = 0;
  const flush = () => {
    if (cur.length) pages.push(cur);
    cur = [];
    used = 0;
  };
  for (let i = 0; i < items.length; i++) {
    if (items[i].newPage) flush();
    // Vast aan het blok ervoor: daar is al besloten.
    const held = i > 0 && items[i - 1].keepNext && !items[i].newPage;
    // Wat samen moet blijven: dit blok en alles wat eraan vastzit.
    let need = items[i].h;
    for (let j = i; items[j]?.keepNext && j + 1 < items.length && !items[j + 1].newPage; j++) need += items[j + 1].h;
    if (!held && cur.length && used + need > pageH + 1e-6) flush();
    cur.push(i);
    used += items[i].h;
  }
  flush();
  return pages;
}
