// Het rack (docs/rack.md): alle inserts van één spoor naast of onder elkaar. Hier de regels
// zonder React (ook in verify:theory): volgorde slepen, wat het rack toont, en wat een
// workspace instelt over hoe inserts en de mixer opengaan.

export interface FloatBox { x: number; y: number; w: number; h: number }

/** Bewaard in de studiostand van het project. `strip` null: het rack volgt het gekozen spoor. */
export interface RackState {
  open: boolean;
  strip?: string | null;
  vertical?: boolean;
  /** Los als zwevend venster; zonder onderin het Edit-venster. */
  float?: FloatBox | null;
  /** Hoogte onderin (px). */
  h?: number;
}

/** Hoe inserts en de mixer opengaan (per workspace, in `Layout.opens`). */
export interface Opens {
  /** Klik op een insert: een los venster (zoals altijd), of het rack van dat spoor. */
  insert: "window" | "rack";
  /** De Mix: wisselen in hetzelfde venster, of een eigen Mix-venster. */
  mixer: "view" | "window";
}

export const DEFAULT_OPENS: Opens = { insert: "window", mixer: "view" };

export function cleanOpens(x: unknown): Opens {
  const o = (x && typeof x === "object" ? x : {}) as Partial<Opens>;
  return { insert: o.insert === "rack" ? "rack" : "window", mixer: o.mixer === "window" ? "window" : "view" };
}

export function cleanRack(x: unknown): RackState | undefined {
  if (!x || typeof x !== "object") return undefined;
  const o = x as Partial<RackState>;
  const f = o.float;
  const box = f && [f.x, f.y, f.w, f.h].every((v) => typeof v === "number" && Number.isFinite(v)) ? { x: f.x, y: f.y, w: f.w, h: f.h } : null;
  const h = typeof o.h === "number" && Number.isFinite(o.h) ? Math.round(Math.max(140, Math.min(2000, o.h))) : undefined;
  return { open: o.open === true, strip: typeof o.strip === "string" ? o.strip : null, vertical: o.vertical === true, float: box, ...(h ? { h } : {}) };
}

/** Een insert van plek `from` naar plek `to` (de plek in de lijst zoals hij nu is; `to` = lengte is achteraan). */
export function moveInsert<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return [...list];
  const out = [...list];
  const [x] = out.splice(from, 1);
  const at = Math.max(0, Math.min(out.length, to > from ? to - 1 : to));
  out.splice(at, 0, x);
  return out;
}

/** Welk spoor het rack toont: vast, of het gekozen spoor; null als dat er niet (meer) is. */
export function rackStrip(st: RackState | undefined, selected: string | null, exists: (id: string) => boolean): string | null {
  if (!st?.open) return null;
  const id = st.strip ?? selected;
  return id && exists(id) ? id : null;
}

/** Waar een gesleepte kolom landt: voor de kolom waar de muis in de eerste helft staat, anders erna. */
export function dropIndex(mids: readonly number[], at: number): number {
  const i = mids.findIndex((m) => at < m);
  return i < 0 ? mids.length : i;
}
