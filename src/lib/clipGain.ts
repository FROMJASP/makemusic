// Clip gain: een gain-lijn met punten in een region (stap 3 van docs/regions-ux.md), vóór de inserts,
// bovenop het eigen volume van de region (`gainDb`). Punten staan op seconden in het bestand, dus
// bijsnijden, verplaatsen en knippen laten de lijn op het geluid liggen. Tussen twee punten recht in dB.
// Afspelen, export (scheduleRegion) en motor (arrange.rs) krijgen dezelfde knikpunten (`gainKnots`): een
// stuk met meer dan een kleine stap in dB wordt LINE_STEPS rechte stukjes in versterking, dus beide
// kanten rekenen hetzelfde. Geen React, geen CSS: verify:theory laadt dit bestand.

export interface GainPoint {
  /** Seconde in het bestand (niet in de region). */
  at: number;
  /** Ten opzichte van het volume van de region, in dB. */
  db: number;
}

export const LINE_MIN_DB = -48;
export const LINE_MAX_DB = 24;
/** Zoveel rechte stukjes per stuk lijn met een verschil in dB. Ook in arrange.rs niet nodig: de motor krijgt de knikpunten. */
export const LINE_STEPS = 8;

const clampDb = (v: number) => Math.max(LINE_MIN_DB, Math.min(LINE_MAX_DB, Math.round(v * 100) / 100));
const dbToGain = (db: number) => Math.pow(10, db / 20);

/** Netjes: oplopend in tijd, geen dubbele plekken (de laatste wint), dB begrensd. Leeg: undefined. */
export function cleanLine(line: GainPoint[] | undefined): GainPoint[] | undefined {
  if (!line?.length) return undefined;
  const out: GainPoint[] = [];
  for (const p of [...line].filter((p) => Number.isFinite(p.at) && Number.isFinite(p.db)).sort((a, b) => a.at - b.at)) {
    const q = { at: Math.max(0, Math.round(p.at * 1e6) / 1e6), db: clampDb(p.db) };
    if (out.length && Math.abs(out[out.length - 1].at - q.at) < 1e-6) out[out.length - 1] = q;
    else out.push(q);
  }
  return out.length ? out : undefined;
}

/** De lijn op seconde `at` in het bestand, in dB. Voor het eerste en na het laatste punt vlak; zonder lijn 0. */
export function lineDbAt(line: GainPoint[] | undefined, at: number): number {
  if (!line?.length) return 0;
  if (at <= line[0].at) return line[0].db;
  const last = line[line.length - 1];
  if (at >= last.at) return last.db;
  let i = 1;
  while (line[i].at < at) i++;
  const a = line[i - 1];
  const b = line[i];
  return b.at > a.at ? a.db + ((b.db - a.db) * (at - a.at)) / (b.at - a.at) : b.db;
}

/**
 * De knikpunten van de lijn als [seconde vanaf `offset` in het bestand, versterking]. Tussen twee punten met
 * meer dan 0,01 dB verschil LINE_STEPS stukjes (recht in versterking, de punten recht in dB). Alleen wat in
 * de region valt (`offset` tot `offset + length`) plus een punt aan elke kant, zodat de lijn daar klopt.
 * Zonder lijn leeg.
 */
export function gainKnots(line: GainPoint[] | undefined, offset: number, length: number): [number, number][] {
  if (!line?.length) return [];
  const pts: GainPoint[] = [];
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    pts.push(p);
    const q = line[i + 1];
    if (q && Math.abs(q.db - p.db) > 0.01) {
      for (let k = 1; k < LINE_STEPS; k++) pts.push({ at: p.at + ((q.at - p.at) * k) / LINE_STEPS, db: p.db + ((q.db - p.db) * k) / LINE_STEPS });
    }
  }
  const a = offset;
  const z = offset + length;
  let lo = 0;
  while (lo + 1 < pts.length && pts[lo + 1].at <= a) lo++;
  let hi = pts.length - 1;
  while (hi - 1 >= 0 && pts[hi - 1].at >= z) hi--;
  return pts.slice(lo, hi + 1).map((p) => [Math.round((p.at - offset) * 1e9) / 1e9, dbToGain(p.db)]);
}

/** De versterking van de knikpunten op `x` (seconden vanaf het begin van de region in het bestand): recht ertussen, vlak erbuiten. */
export function knotGainAt(knots: [number, number][], x: number): number {
  if (!knots.length) return 1;
  if (x <= knots[0][0]) return knots[0][1];
  const n = knots.length;
  if (x >= knots[n - 1][0]) return knots[n - 1][1];
  let i = 1;
  while (knots[i][0] < x) i++;
  const [x0, y0] = knots[i - 1];
  const [x1, y1] = knots[i];
  return x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y1;
}

/** Een punt erbij op `at` (seconde in het bestand). Zonder `db`: wat de lijn daar al geeft, dus het klinkt niet anders. */
export function addPoint(line: GainPoint[] | undefined, at: number, db?: number): GainPoint[] {
  return cleanLine([...(line ?? []), { at, db: db ?? lineDbAt(line, at) }]) ?? [];
}

/** Punt `i` naar een nieuwe plek en waarde; nooit voorbij zijn buren. */
export function movePoint(line: GainPoint[], i: number, at: number, db: number): GainPoint[] {
  const lo = i > 0 ? line[i - 1].at + 1e-4 : 0;
  const hi = i < line.length - 1 ? line[i + 1].at - 1e-4 : Infinity;
  const out = line.slice();
  out[i] = { at: Math.max(lo, Math.min(hi, at)), db: clampDb(db) };
  return out;
}

/** Punt `i` weg; het laatste punt weg is geen lijn. */
export function removePoint(line: GainPoint[], i: number): GainPoint[] | undefined {
  return cleanLine(line.filter((_, k) => k !== i));
}

/** Alle punten tussen `from` en `to` (seconden in het bestand) `d` dB hoger; met een stuk tussen twee punten zijn die twee. */
export function shiftPoints(line: GainPoint[], idx: number[], d: number): GainPoint[] {
  const set = new Set(idx);
  return line.map((p, i) => (set.has(i) ? { at: p.at, db: clampDb(p.db + d) } : p));
}

/** Het geluid omgedraaid (Reverse maakt een nieuw bestand van `duration` seconden): de lijn gespiegeld. */
export function reverseLine(line: GainPoint[] | undefined, duration: number): GainPoint[] | undefined {
  return cleanLine(line?.map((p) => ({ at: duration - p.at, db: p.db })));
}

/** De lijn voor een nieuw bestand dat het stuk `offset` tot `offset + length` van het oude is (PROCESS):
 *  de punten erin schuiven mee, aan de randen een punt met wat de lijn daar gaf. */
export function lineFrom(line: GainPoint[] | undefined, offset: number, length: number): GainPoint[] | undefined {
  if (!line?.length) return undefined;
  const inside = line.filter((p) => p.at > offset && p.at < offset + length).map((p) => ({ at: p.at - offset, db: p.db }));
  return cleanLine([{ at: 0, db: lineDbAt(line, offset) }, ...inside, { at: length, db: lineDbAt(line, offset + length) }]);
}
