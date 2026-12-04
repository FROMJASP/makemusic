// Track folders (docs/folders.md, stap 6 van docs/gaten.md): sporen in een map om in te klappen, te verbergen, samen
// te dempen en solo te zetten, zonder dat het een bus is. Een map is `TrackSpec.kind` "folder"; de leden wijzen ernaar
// met `group`, net als bij een groep, zodat de sporenlijst, slepen en inklappen hetzelfde werken. Alles wat over
// geluid gaat (mixer, motor, export, sends) kijkt naar `kind === "group"` en laat een map dus links liggen: een lid
// van een map speelt gewoon in de master. Zonder React, zodat scripts/verify-folders.ts het narekent.

import type { TrackSpec } from "./song";

type T = Pick<TrackSpec, "id" | "kind" | "group">;

export const isFolder = (t: Pick<TrackSpec, "kind"> | undefined | null) => t?.kind === "folder";

/** Een groep of een map: iets met leden (inklappen, de lijst, slepen). */
export const isBox = (t: Pick<TrackSpec, "kind"> | undefined | null) => t?.kind === "group" || t?.kind === "folder";

/** De map van een spoor, of null (geen map, of zijn `group` is een groep). */
export function folderOf(tracks: readonly T[], t: T | undefined): string | null {
  if (!t?.group || isBox(t)) return null;
  return tracks.some((x) => x.id === t.group && x.kind === "folder") ? t.group : null;
}

/**
 * Demp en solo met de mappen erin: een gedempte map dempt zijn leden, een map in solo zet zijn leden in solo. De map
 * zelf blijft zoals hij stond (hij klinkt niet). Zonder mappen dezelfde objecten terug.
 */
export function withFolders<M extends Record<string, boolean | undefined>>(tracks: readonly T[], mute: M, solo: M): { mute: M; solo: M } {
  let m = mute;
  let s = solo;
  for (const t of tracks) {
    const f = folderOf(tracks, t);
    if (!f) continue;
    if (mute[f] && !m[t.id]) m = { ...m, [t.id]: true };
    if (solo[f] && !s[t.id]) s = { ...s, [t.id]: true };
  }
  return { mute: m, solo: s };
}
