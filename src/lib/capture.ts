// Capture (zoals Pro Tools, Cmd+R): van de tijdselectie op een audiospoor wordt een nieuwe clip in de
// Clips-lijst gemaakt. Een gecapturede clip is alleen een verwijzing: welke take, vanaf waar in het
// bestand en hoe lang (net als een region, maar zonder plek op de tijdlijn). De tijdlijn verandert
// niet. Uit de Clips sleep je hem naar een spoor zoals een take. Geen React hier, zodat het rekenwerk
// na te rekenen is (scripts/verify-capture.ts).

import type { Take } from "@/db/schema";
import { MIN_LENGTH, fileSec, regionEnd, takeSeconds, type Region, type RegionTime } from "./regions";

/** Een clip uit Capture: een stuk van een take, met een eigen naam. */
export interface CapturedClip {
  id: string;
  takeId: string;
  name: string;
  /** Vanaf waar in het bestand, in seconden. */
  offset: number;
  /** Hoe lang, in seconden. */
  length: number;
  /** Wanneer gemaakt (ISO), voor de volgorde in de lijst. */
  createdAt: string;
}

/** Wat een clip in de lijst moet weten: de take en het stuk ervan. */
export interface ClipPart {
  take: Take;
  offset: number;
  length: number;
}

/**
 * De stukken van `regions` (één spoor) die binnen maat `from` tot `to` klinken, als clips. Elke region
 * die de selectie raakt geeft er een; wat buiten de selectie valt gaat eraf. Gedempte regions doen mee
 * (je ziet ze), een stukje korter dan `MIN_LENGTH` niet. De volgorde is die van de tijdlijn.
 */
export function captureRange(regions: readonly Region[], from: number, to: number, rt: RegionTime): { takeId: string; offset: number; length: number; start: number }[] {
  const a0 = Math.min(from, to);
  const b0 = Math.max(from, to);
  const out: { takeId: string; offset: number; length: number; start: number }[] = [];
  for (const r of [...regions].sort((x, y) => x.start - y.start)) {
    const end = regionEnd(r, rt);
    const a = Math.max(a0, r.start);
    const b = Math.min(b0, end);
    if (b - a <= 1e-9) continue;
    const offset = r.offset + (a > r.start ? fileSec(rt, r, r.start, a) : 0);
    const length = Math.min(r.length - (offset - r.offset), fileSec(rt, r, a, b));
    if (length < MIN_LENGTH - 1e-9) continue;
    out.push({ takeId: r.takeId, offset, length, start: a });
  }
  return out;
}

/** Een hele region als clip. */
export function captureRegion(r: Region): { takeId: string; offset: number; length: number } {
  return { takeId: r.takeId, offset: r.offset, length: r.length };
}

/**
 * Namen voor `n` nieuwe clips. Eén clip krijgt `name` zelf; meer krijgen `name 1`, `name 2` enz. Een naam
 * die al bestaat (in `taken`, hoofdletters tellen niet) schuift door naar het volgende vrije nummer.
 */
export function captureNames(name: string, n: number, taken: readonly string[]): string[] {
  const base = name.trim().slice(0, 110) || "Clip";
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  const out: string[] = [];
  const free = (x: string) => !used.has(x.toLowerCase());
  if (n === 1 && free(base)) return [base];
  let k = 1;
  while (out.length < n) {
    const x = `${base} ${k++}`;
    if (free(x)) {
      out.push(x);
      used.add(x.toLowerCase());
    }
  }
  return out;
}

/**
 * Het voorstel in de naamvraag: de naam van de (eerste) take met een volgnummer erachter dat nog vrij is,
 * zoals Pro Tools "Gtr_01-03" maakt.
 */
export function suggestName(takeName: string, taken: readonly string[]): string {
  const base = takeName.replace(/\.(wav|aiff?|flac|mp3|ogg|m4a)$/i, "").trim() || "Clip";
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  for (let k = 1; ; k++) {
    const x = `${base}-${String(k).padStart(2, "0")}`;
    if (!used.has(x.toLowerCase())) return x;
  }
}

/** Nieuwe clips maken (met ids en tijd) uit wat `captureRange`/`captureRegion` gaf. */
export function makeClips(parts: readonly { takeId: string; offset: number; length: number }[], names: readonly string[], newId: () => string, now: Date): CapturedClip[] {
  return parts.map((p, i) => ({ id: newId(), takeId: p.takeId, name: names[i] ?? names[names.length - 1] ?? "Clip", offset: p.offset, length: p.length, createdAt: now.toISOString() }));
}

/**
 * De take en het stuk achter een id uit de Clips (een take of een gecapturede clip), of null. Een clip
 * van een weggegooide take bestaat niet meer; een clip valt nooit buiten zijn bestand.
 */
export function clipPart(id: string, takes: readonly Take[], captured: readonly CapturedClip[] | undefined): ClipPart | null {
  const c = captured?.find((x) => x.id === id);
  const takeId = c ? c.takeId : id;
  const take = takes.find((t) => t.id === takeId);
  if (!take) return null;
  if (!c) {
    const offset = Math.max(0, take.offsetMs / 1000);
    return { take, offset, length: Math.max(MIN_LENGTH, takeSeconds(take) - offset) };
  }
  const total = takeSeconds(take);
  const offset = Math.max(0, total > 0 ? Math.min(c.offset, total - MIN_LENGTH) : c.offset);
  const length = Math.max(MIN_LENGTH, total > 0 ? Math.min(c.length, total - offset) : c.length);
  return { take, offset, length };
}

/** Ligt dit stuk van het bestand ergens op de tijdlijn (een region uit dezelfde take die het overlapt)? */
export function clipUsed(c: Pick<CapturedClip, "takeId" | "offset" | "length">, regions: readonly Region[]): boolean {
  return regions.some((r) => r.takeId === c.takeId && r.offset < c.offset + c.length - 1e-6 && r.offset + r.length > c.offset + 1e-6);
}
