"use client";

// Herladen of sluiten binnen de wachttijd van opslaan (3-12-2026). De studio stuurt
// de laatste wijziging dan meteen weg (`ProjectBackend.flush`, keepalive), maar de
// nieuwe pagina kan het project al lezen voordat die aankomt, en toont dan de oude
// stand. Daarom gaat de wijziging ook in sessionStorage van dit venster: bij het
// openen zet de studio hem er weer op en slaat op. Zetten is dubbel doen zonder
// schade (src/lib/songPatch.ts), dus ook als de keepalive wel aankwam klopt het.

import type { Op } from "@/lib/songPatch";

const KEY = "ohmydaw-unsaved";
/** Ouder dan dit is niet meer van "net herladen". */
const FRESH_MS = 10 * 60_000;

export type Rescue = { id: string; ops: Op[]; title: string; at: number };

export function stashUnsaved(r: Omit<Rescue, "at">): void {
  try {
    const s = JSON.stringify({ ...r, at: Date.now() });
    if (s.length < 2_000_000) sessionStorage.setItem(KEY, s);
  } catch {}
}

/** De wijziging van dit project die bij het sluiten nog niet opgeslagen was, of null. */
export function unsavedFor(id: string): Rescue | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Rescue | null;
    if (!r || r.id !== id || !Array.isArray(r.ops) || Date.now() - r.at > FRESH_MS) return null;
    return r;
  } catch {
    return null;
  }
}

export function clearUnsaved(id: string): void {
  try {
    if (unsavedFor(id) || JSON.parse(sessionStorage.getItem(KEY) ?? "null")?.id === id) sessionStorage.removeItem(KEY);
  } catch {}
}
