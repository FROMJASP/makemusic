// De clip gain-lijn in beeld (stap 3 van docs/regions-ux.md): waar hij ligt in een region, gedeeld door
// RegionClip (aanwijzen en slepen) en LaneCanvas (de rest). Geen React, geen CSS.

import { lineDbAt } from "@/lib/clipGain";
import { dbToFader, faderToDb } from "@/lib/mixer";
import { barAfterFile, fileSec, type Region, type RegionTime } from "@/lib/regions";

/** Hoogte van een dB-waarde in een region van `h` pixels: bovenaan +12 dB, zoals de fader en de volumelijn. */
export const dbY = (db: number, h: number) => 12 + (1 - dbToFader(db)) * Math.max(0, h - 4 - 12);
/** Andersom: de dB-waarde op hoogte `y`. */
export const yDb = (y: number, h: number) => faderToDb(Math.max(0, Math.min(1, 1 - (y - 12) / Math.max(1, h - 4 - 12))));

/** Seconde in het bestand op `x` pixels in de region, en andersom. */
export const atOfX = (r: Region, rt: RegionTime, barW: number, x: number) => r.offset + fileSec(rt, r, r.start, r.start + x / barW);
export const xOfAt = (r: Region, rt: RegionTime, barW: number, at: number) => (barAfterFile(rt, r, r.start, at - r.offset) - r.start) * barW;

/** De lijn als punten [x, y] in de region (breedte `w`), met tussenpunten zodat hij de fadercurve volgt, en de grepen. */
export function gainLinePath(r: Region, rt: RegionTime, barW: number, w: number, h: number): { path: [number, number][]; handles: { i: number; x: number; y: number }[] } {
  const g = r.gainDb ?? 0;
  const line = r.gainLine;
  const yAt = (x: number) => dbY(g + lineDbAt(line, atOfX(r, rt, barW, x)), h);
  const handles = (line ?? []).map((p, i) => ({ i, x: xOfAt(r, rt, barW, p.at), y: dbY(g + p.db, h) })).filter((p) => p.x >= -0.5 && p.x <= w + 0.5);
  const xs = new Set<number>([0, w, ...handles.map((p) => p.x)]);
  const step = Math.max(4, w / 300);
  if (line && line.length > 1) for (let x = step; x < w; x += step) xs.add(x);
  const path = [...xs].sort((a, b) => a - b).map((x) => [x, yAt(x)] as [number, number]);
  return { path, handles };
}
