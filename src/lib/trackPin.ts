// Sporen vastzetten (Track Pin, zoals Pro Tools 2026.4): een vastgezet spoor staat
// bovenaan het Edit-venster en blijft daar bij verticaal scrollen; staand en in de
// mixer blijft het links. Meer tegelijk mag. De lijst staat in de studiostand van het
// project (`StudioState.pinned`). Geen React hier: in verify:theory.

/** Aan of uit voor `ids`: staan ze allemaal vast, dan los, anders allemaal vast. */
export function togglePins(pinned: readonly string[], ids: readonly string[]): string[] {
  const all = ids.length > 0 && ids.every((id) => pinned.includes(id));
  return all ? pinned.filter((id) => !ids.includes(id)) : [...pinned, ...ids.filter((id) => !pinned.includes(id))];
}

/**
 * De rijen met de vastgezette vooraan, in hun eigen volgorde. Een vastgezette groep
 * neemt zijn leden mee; een vastgezet lid staat los vooraan (zonder groepsrand).
 * Geeft ook hoeveel rijen vooraan vastgezet zijn.
 */
export function pinFirst<R extends { tr: { id: string; group?: string }; depth: number }>(rows: readonly R[], pinned: readonly string[]): { rows: R[]; count: number } {
  if (!pinned.length) return { rows: [...rows], count: 0 };
  const set = new Set(pinned);
  const isPinned = (r: R) => set.has(r.tr.id) || (r.depth > 0 && !!r.tr.group && set.has(r.tr.group));
  const front: R[] = [];
  const rest: R[] = [];
  for (const r of rows) (isPinned(r) ? front : rest).push(r);
  // Een lid zonder vastgezette groep erboven is los vooraan: geen inspringing.
  const lone = front.map((r) => (r.depth > 0 && !(r.tr.group && set.has(r.tr.group)) ? { ...r, depth: 0 } : r));
  return { rows: [...lone, ...rest], count: front.length };
}

/** Waar elke vastgezette rij blijft staan: de opgetelde maat van de rijen ervoor. */
export function pinOffsets(sizes: readonly number[]): number[] {
  const out: number[] = [];
  let at = 0;
  for (const s of sizes) {
    out.push(at);
    at += s;
  }
  return out;
}
