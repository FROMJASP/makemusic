// Markers (docs/markers.md, lijst uit docs/gaten.md stap 2): plekken met een naam, kleur en nummer, los van de delen
// (secties met akkoorden, de arranger). Zoals de memory locations van Pro Tools, de markers van Logic en Cubase en de
// markers van REAPER: "ga naar marker 3" springt naar de marker met nummer 3, niet naar de derde van links. Een nummer
// blijft aan zijn marker, ook als hij verschuift. Zonder React, zodat scripts/verify-markers.ts het narekent.

/** Een marker op de tijdlijn. `at` in maten (mag een deel van een maat zijn, zoals de cursor). */
export interface Marker {
  id: string;
  /** Vast nummer, vanaf 1; "ga naar marker n". */
  num: number;
  at: number;
  name: string;
  /** Een kleur uit `MARKER_PALETTE`; zonder de kleur van zijn nummer. */
  color?: string;
}

export const MARKER_PALETTE = ["#e0629a", "#8fb4ff", "#4fd3b5", "#b58ae8", "#a8c94f", "#e8443a", "#6f8796", "#d4d4d4"];
/** Zoveel markers hoogstens in een project. */
export const MAX_MARKERS = 999;

/** De kleur van een marker: zijn eigen, anders die van zijn nummer. */
export const markerColor = (m: Pick<Marker, "num" | "color">) => m.color ?? MARKER_PALETTE[(m.num - 1) % MARKER_PALETTE.length];

/** De markers op volgorde van plek (gelijk: op nummer). */
export function sortMarkers(list: readonly Marker[]): Marker[] {
  return [...list].sort((a, b) => a.at - b.at || a.num - b.num);
}

/** Het kleinste nummer vanaf 1 dat nog vrij is. */
export function freeNumber(list: readonly Marker[]): number {
  const used = new Set(list.map((m) => m.num));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** Een marker erbij op `at` (niet voor maat 0): het eerste vrije nummer, de naam "Marker n" als er geen is. */
export function addMarker(list: readonly Marker[], at: number, id: string, name?: string): { list: Marker[]; marker: Marker } {
  const num = freeNumber(list);
  const marker: Marker = { id, num, at: Math.max(0, at), name: (name ?? "").trim().slice(0, 60) || `Marker ${num}` };
  return { list: sortMarkers([...list, marker]), marker };
}

/** De marker met dit nummer, of null. */
export const markerByNum = (list: readonly Marker[], num: number) => list.find((m) => m.num === num) ?? null;

/** De eerste marker na `at` (verder dan een halve pixel, `eps` maten), of null. */
export function nextMarker(list: readonly Marker[], at: number, eps = 1e-6): Marker | null {
  return sortMarkers(list).find((m) => m.at > at + eps) ?? null;
}

/** De laatste marker voor `at`, of null. */
export function prevMarker(list: readonly Marker[], at: number, eps = 1e-6): Marker | null {
  return sortMarkers(list).reverse().find((m) => m.at < at - eps) ?? null;
}

/**
 * Een marker een ander nummer geven. Heeft een andere marker dat nummer al, dan ruilen ze (zoals Pro Tools: een nummer
 * is van één marker). Nummers onder 1 of geen geheel getal: niets.
 */
export function renumber(list: readonly Marker[], id: string, num: number): Marker[] {
  const me = list.find((m) => m.id === id);
  if (!me || !Number.isInteger(num) || num < 1 || num > MAX_MARKERS) return sortMarkers(list);
  return sortMarkers(list.map((m) => (m.id === id ? { ...m, num } : m.num === num ? { ...m, num: me.num } : m)));
}

/** Nummers opnieuw van links naar rechts, vanaf 1. */
export function numberByPosition(list: readonly Marker[]): Marker[] {
  return sortMarkers(list).map((m, i) => ({ ...m, num: i + 1 }));
}

/** Wat er in een project staat, opgeschoond: geldige plekken, unieke id's en nummers (een dubbel nummer krijgt een vrij). */
export function cleanMarkers(x: unknown): Marker[] {
  if (!Array.isArray(x)) return [];
  const out: Marker[] = [];
  const ids = new Set<string>();
  for (const m of x.slice(0, MAX_MARKERS)) {
    if (!m || typeof m !== "object") continue;
    const o = m as Record<string, unknown>;
    if (typeof o.id !== "string" || ids.has(o.id) || typeof o.at !== "number" || !Number.isFinite(o.at)) continue;
    let num = typeof o.num === "number" && Number.isInteger(o.num) && o.num >= 1 ? o.num : 0;
    if (!num || out.some((y) => y.num === num)) num = freeNumber(out);
    ids.add(o.id);
    out.push({
      id: o.id,
      num,
      at: Math.max(0, o.at),
      name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 60) : `Marker ${num}`,
      ...(typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color) ? { color: o.color.toLowerCase() } : {}),
    });
  }
  return sortMarkers(out);
}

/** Alle plekken door `fn` (tijd invoegen of weghalen, Shuffle). */
export function mapMarkers(list: readonly Marker[], fn: (at: number) => number): Marker[] {
  return sortMarkers(list.map((m) => {
    const at = fn(m.at);
    return at === m.at ? m : { ...m, at };
  }));
}
