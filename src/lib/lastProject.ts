// Het project dat je het laatst open had, zodat Projects je er met één klik
// naar terugbrengt. Per computer, alleen het adres en de naam.

const KEY = "ohmydaw-last-project";

export interface LastProject {
  id: string;
  href: string;
  title: string;
  /** Wat Projects van het huidige project laat zien; ontbreekt bij oudere gegevens. */
  info?: { key: string; bpm: number; rate?: number; bars: number; tracks: number };
}

export function rememberProject(p: LastProject) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
}

/** Voor useSyncExternalStore: de ruwe tekst, zodat React hem kan vergelijken. */
export function lastProjectRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function parseLastProject(raw: string | null): LastProject | null {
  try {
    const v = JSON.parse(raw ?? "null") as LastProject | null;
    return v && typeof v.href === "string" && typeof v.id === "string" ? v : null;
  } catch {
    return null;
  }
}
