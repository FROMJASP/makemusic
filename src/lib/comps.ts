// Meerdere comps per spoor, zoals in Logic: weet je nog niet welke versie het
// wordt, maak dan een tweede comp en wissel. Een comp is de lijst regions van
// dat spoor; de actieve staat in `song.regions`, de andere in `song.comps`.
// De takes zelf blijven onaangeraakt.

import type { Region } from "./regions";
import type { SongData } from "./song";

export interface CompSets {
  active: number;
  sets: { name: string; regions: Region[] }[];
}

/** De comps van een spoor, met de actieve bijgewerkt uit `regions`. */
export function compsOf(song: SongData, trackId: string, current: Region[], name = (n: number) => `Comp ${n}`): CompSets {
  const c = song.comps?.[trackId];
  if (!c || !c.sets.length) return { active: 0, sets: [{ name: name(1), regions: current }] };
  const sets = c.sets.map((x, i) => (i === c.active ? { ...x, regions: current } : x));
  return { active: Math.min(c.active, sets.length - 1), sets };
}

/** Een nieuwe comp, als kopie van de huidige, en die wordt actief. */
export function newComp(song: SongData, trackId: string, current: Region[], name = (n: number) => `Comp ${n}`): SongData {
  const c = compsOf(song, trackId, current, name);
  const copy = current.map((r) => ({ ...r, id: `${r.id}-c${c.sets.length + 1}` }));
  const sets = [...c.sets, { name: name(c.sets.length + 1), regions: copy }];
  return { ...song, comps: { ...(song.comps ?? {}), [trackId]: { active: sets.length - 1, sets } }, regions: { ...(song.regions ?? {}), [trackId]: copy } };
}

/** Naar een andere comp: de huidige wordt eerst bewaard. */
export function switchComp(song: SongData, trackId: string, current: Region[], index: number): SongData {
  const c = compsOf(song, trackId, current);
  if (index < 0 || index >= c.sets.length || index === c.active) return song;
  return {
    ...song,
    comps: { ...(song.comps ?? {}), [trackId]: { active: index, sets: c.sets } },
    regions: { ...(song.regions ?? {}), [trackId]: c.sets[index].regions },
  };
}

export function renameComp(song: SongData, trackId: string, current: Region[], index: number, label: string): SongData {
  const c = compsOf(song, trackId, current);
  const t = label.trim().slice(0, 40);
  if (!t || !c.sets[index]) return song;
  const sets = c.sets.map((x, i) => (i === index ? { ...x, name: t } : x));
  return { ...song, comps: { ...(song.comps ?? {}), [trackId]: { active: c.active, sets } } };
}

/** Een comp weggooien (niet de laatste). Was hij actief, dan de vorige. */
export function deleteComp(song: SongData, trackId: string, current: Region[], index: number): SongData {
  const c = compsOf(song, trackId, current);
  if (c.sets.length < 2 || !c.sets[index]) return song;
  const sets = c.sets.filter((_, i) => i !== index);
  const active = index === c.active ? Math.max(0, index - 1) : c.active > index ? c.active - 1 : c.active;
  return {
    ...song,
    comps: { ...(song.comps ?? {}), [trackId]: { active, sets } },
    regions: { ...(song.regions ?? {}), [trackId]: sets[active].regions },
  };
}

/** Een take verbergen of weer tonen (weggooien is iets anders). */
export function toggleHidden(hidden: string[] | undefined, takeId: string): string[] {
  const list = hidden ?? [];
  return list.includes(takeId) ? list.filter((x) => x !== takeId) : [...list, takeId];
}
