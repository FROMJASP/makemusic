// Waar het radial menu zijn instellingen bewaart (per computer, zoals de sneltoetsen): aan of uit, of de zijknop
// van de muis het ook opent, en per sneltoetsenset een eigen indeling (radial.ts). Het rekenwerk staat in radial.ts.

import { COMMANDS } from "./hotkeys";
import { cleanLayout, DEFAULT_LAYOUT, PLACE_ACTIONS, type RadialLayout } from "./radial";

export interface RadialPrefs {
  /** Uitgezet (Preferences of het vaste vak in de ring). */
  off?: boolean;
  /** De zijknop van de muis (terug, knop 4) opent het menu ook, vasthouden en loslaten zoals de toets. */
  side?: boolean;
  /** Per sneltoetsenset (id) een eigen indeling; zonder geldt de standaard. */
  layouts?: Record<string, RadialLayout>;
}

const KEY = "ohmydaw-radial";
const CMDS = new Set<string>(COMMANDS.map((c) => c.id));
const ALL_ACTIONS = new Set(Object.values(PLACE_ACTIONS).flat());
/** Bestaat deze handeling (een commando, of een handeling van de region of de piano roll)? */
export const knownAction = (id: string) => (id.startsWith("cmd:") ? CMDS.has(id.slice(4)) : ALL_ACTIONS.has(id));

let cache: RadialPrefs | null = null;
const listeners = new Set<() => void>();
const EMPTY: RadialPrefs = {};

export function radialPrefs(): RadialPrefs {
  if (cache) return cache;
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as RadialPrefs;
    const layouts: Record<string, RadialLayout> = {};
    for (const [id, l] of Object.entries(raw.layouts ?? {})) layouts[id] = cleanLayout(l, knownAction);
    cache = { off: !!raw.off, side: !!raw.side, layouts };
  } catch {
    cache = { layouts: {} };
  }
  return cache;
}

export function setRadialPrefs(fn: (p: RadialPrefs) => RadialPrefs) {
  cache = fn(radialPrefs());
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Geen opslag: dan geldt het voor nu.
  }
  listeners.forEach((l) => l());
}

export function subscribeRadial(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export const serverRadial = () => EMPTY;

/** De indeling van een sneltoetsenset (de standaard als hij geen eigen heeft). */
export function layoutFor(setId: string, p: RadialPrefs = radialPrefs()): RadialLayout {
  return p.layouts?.[setId] ?? DEFAULT_LAYOUT;
}
