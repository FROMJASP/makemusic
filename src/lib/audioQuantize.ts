// Audio kwantiseren (docs/quantize.md), zoals Elastic Audio in Pro Tools, Flex Time in Logic en
// Warp in Ableton. De aanslagen van een take (de motor zoekt ze, transients.ts) schuiven naar
// het raster met een sterkte, een swing en een venster. Dat wordt een lijst warp-markers in de
// region (`Region.elastic.markers`); de motor rekent per stuk tussen twee markers met de stretcher.
//
// Gekoppeld (meerdere microfoons op een drumstel): de aanslagen van alle regions samen bepalen
// één verschuiving in de tijd, en elke region krijgt markers op dezelfde plekken. Zo blijft de
// fase tussen de microfoons gelijk.
//
// Zonder React, in `verify:theory`.

import { MAX_STRETCH, MIN_STRETCH, fileAtQ, qOfFile, setElastic, type Region, type RegionTime } from "./regions";

export { hasMarkers } from "./regions";

export interface QuantizeOpts {
  /** Raster in kwartnoten: 1 is een kwart, 0,5 een achtste, 0,25 een zestiende. */
  grid: number;
  /** Hoe ver naar het raster, 0 tot 100 procent. */
  strength: number;
  /** Swing, 0 tot 100: elke tweede rasterplek schuift op, 100 is een triool (een derde stap). */
  swing: number;
  /** Alleen aanslagen dichter dan dit bij het raster, in procent van een halve stap (100 is alles). */
  window: number;
}

export const QUANTIZE_DEFAULTS: QuantizeOpts = { grid: 0.25, strength: 100, swing: 0, window: 100 };

/** Hoe dicht twee aanslagen (in seconden) bij elkaar mogen liggen en toch één zijn (gekoppeld). */
export const LINK_SECONDS = 0.015;
/** Markers niet dichter bij elkaar dan dit (seconden), in het bestand en zoals het klinkt. */
export const MIN_GAP = 0.004;

/** De rasterplek voor kwartnoot `q`: de dichtstbijzijnde, met swing op de oneven plekken. */
export function gridTarget(q: number, o: QuantizeOpts): number {
  const g = o.grid;
  const shift = (Math.max(0, Math.min(100, o.swing)) / 100) * (g / 3);
  const k0 = Math.floor(q / g);
  let best = k0 * g;
  for (let k = k0 - 1; k <= k0 + 2; k++) {
    const p = k * g + (Math.abs(k) % 2 === 1 ? shift : 0);
    if (Math.abs(p - q) < Math.abs(best - q)) best = p;
  }
  return best;
}

/** Waar aanslag `q` (kwartnoten) heen gaat, of null als hij buiten het venster valt. */
export function movedTo(q: number, o: QuantizeOpts): number | null {
  const target = gridTarget(q, o);
  const win = (Math.max(0, Math.min(100, o.window)) / 100) * (o.grid / 2);
  if (Math.abs(target - q) > win + 1e-9) return null;
  return q + (Math.max(0, Math.min(100, o.strength)) / 100) * (target - q);
}

/**
 * Markers (bestand, zoals het klinkt) netjes maken: oplopend in beide, niet te dicht, en tussen
 * twee markers niet sneller of trager dan `MIN_STRETCH`/`MAX_STRETCH`. De eerste en laatste (de
 * randen van de region) blijven altijd; wat niet past valt weg.
 */
export function cleanMarkers(list: [number, number][]): [number, number][] {
  if (list.length < 2) return list;
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const ok = (a: [number, number], b: [number, number]) => {
    const df = b[0] - a[0];
    const dv = b[1] - a[1];
    if (df < MIN_GAP || dv < MIN_GAP) return false;
    const r = dv / df;
    return r >= MIN_STRETCH && r <= MAX_STRETCH;
  };
  const out: [number, number][] = [first];
  for (const m of sorted.slice(1, -1)) if (ok(out[out.length - 1], m)) out.push(m);
  while (out.length > 1 && !ok(out[out.length - 1], last)) out.pop();
  out.push(last);
  return out;
}

/** Een region klaar voor kwantiseren: elastisch, zonder oude markers (kwantiseren gaat altijd uit
 *  van het origineel, dus 50% twee keer is 50%), en met het gekozen algoritme. */
export function prepared(r: Region, rt: RegionTime, mode?: "rhythmic" | "poly"): Region {
  const e = setElastic(r, true, rt).elastic!;
  const pick = mode === undefined ? e.mode : mode === "rhythmic" ? "rhythmic" : undefined;
  return { ...r, elastic: { bpm: e.bpm, ...(pick ? { mode: pick } : {}) } };
}

export interface QuantizeItem {
  region: Region;
  /** Aanslagen in seconden van het bestand (al gefilterd op gevoeligheid). */
  onsets: number[];
}

/**
 * Kwantiseren. Geeft per region-id de nieuwe region. `linked`: alle regions krijgen dezelfde
 * verschuiving (de aanslagen samen), anders elke region zijn eigen.
 */
export function quantize(items: QuantizeItem[], rt: RegionTime, o: QuantizeOpts, linked: boolean, mode?: "rhythmic" | "poly"): Map<string, Region> {
  const map = rt.map;
  const out = new Map<string, Region>();
  const ready = items.map((it) => ({ r: prepared(it.region, rt, mode), onsets: it.onsets }));
  // Aanslagen als kwartnoten op de tijdlijn, binnen de region (niet op de randen zelf).
  const qsOf = (r: Region, onsets: number[]) =>
    onsets.filter((f) => f > r.offset + MIN_GAP && f < r.offset + r.length - MIN_GAP).map((f) => qOfFile(rt, r, f));
  // Samen: één lijst van plekken, aanslagen dicht bij elkaar (in seconden) tellen als één (de vroegste).
  const cluster = (qs: number[]) => {
    const sorted = [...qs].sort((a, b) => a - b);
    const res: number[] = [];
    for (const q of sorted) {
      const prev = res[res.length - 1];
      if (prev !== undefined && map.secOfQ(q) - map.secOfQ(prev) < LINK_SECONDS) continue;
      res.push(q);
    }
    return res;
  };
  const shared = linked ? cluster(ready.flatMap(({ r, onsets }) => qsOf(r, onsets))) : null;
  for (const { r, onsets } of ready) {
    const e = r.elastic!;
    const q0 = map.qAt(r.start);
    const q1 = qOfFile(rt, r, r.offset + r.length);
    const zero = q0 - (r.offset * e.bpm) / 60;
    const places = (shared ?? cluster(qsOf(r, onsets))).filter((q) => q > q0 && q < q1);
    const list: [number, number][] = [
      [r.offset, r.offset],
      [r.offset + r.length, r.offset + r.length],
    ];
    for (const q of places) {
      const to = movedTo(q, o);
      if (to === null || Math.abs(to - q) < 1e-9) continue;
      // De plek in het bestand (zonder markers) en waar hij moet klinken, als seconde "zoals het klinkt".
      list.push([fileAtQ(rt, r, q), ((to - zero) * 60) / e.bpm]);
    }
    const markers = cleanMarkers(list);
    const moved = markers.length > 2;
    out.set(r.id, moved ? { ...r, elastic: { ...e, markers } } : r);
  }
  return out;
}

/** De markers eraf (de region klinkt weer gelijkmatig, op zijn eigen tempo). */
export function clearMarkers(r: Region): Region {
  if (!r.elastic?.markers) return r;
  const e = { ...r.elastic };
  delete e.markers;
  return { ...r, elastic: e };
}

/** Gevoeligheid (0 tot 100) naar de laagste sterkte die meedoet. 80 laat de zachtste 20% weg. */
export function minStrength(sensitivity: number): number {
  const s = Math.max(0, Math.min(100, sensitivity));
  return Math.pow(1 - s / 100, 1.5);
}

/** De aanslagen van een take tussen twee seconden van het bestand, gefilterd op gevoeligheid. */
export function transientsIn(tr: { t: ArrayLike<number>; s: ArrayLike<number> }, from: number, to: number, sensitivity: number): number[] {
  const min = minStrength(sensitivity);
  const out: number[] = [];
  for (let i = 0; i < tr.t.length; i++) if (tr.t[i] >= from && tr.t[i] < to && tr.s[i] >= min) out.push(tr.t[i]);
  return out;
}
