// Scratch Pads (docs/scratchpads.md), zoals Studio One: een tweede tijdlijn op dezelfde sporen om ideeën te proberen.
// Wat getoond wordt staat in de gewone velden; wisselen ruilt ze om met wat in `SongData.pads` bewaard is, zodat alle
// andere code (motor, export, opslaan) niets hoeft te weten. Geen React: scripts/verify-scratchpads.ts.

import type { ClipBase } from "./drums";
import type { Region } from "./regions";
import type { Section, SongData } from "./song";

export const SONG = "song";

export interface ScratchPad {
  id: string;
  name: string;
  regions: Record<string, Region[]>;
  midiClips: Record<string, ClipBase[]>;
  drumClips: Record<string, ClipBase[]>;
  sections: Section[];
}

/** Welke plek nu getoond wordt. */
export const activePad = (d: SongData) => d.padActive ?? SONG;

/** Alle plekken in volgorde: de song, dan de pads (ook de getoonde). */
export function padList(d: SongData): { id: string; name: string }[] {
  const cur = activePad(d);
  const stored = d.pads ?? [];
  const names = new Map(stored.map((p) => [p.id, p.name]));
  const ids = [SONG, ...stored.filter((p) => p.id !== SONG).map((p) => p.id)];
  if (cur !== SONG && !ids.includes(cur)) ids.push(cur);
  return orderOf(d, ids).map((id) => ({ id, name: id === SONG ? "Song" : (names.get(id) ?? d.padName ?? id) }));
}
function orderOf(d: SongData, ids: string[]): string[] {
  const o = d.padOrder ?? [];
  return [...ids].sort((a, b) => (a === SONG ? -1 : b === SONG ? 1 : (o.indexOf(a) + 1 || 1e9) - (o.indexOf(b) + 1 || 1e9)));
}

/** Wat nu getoond wordt, als pad. */
function take(d: SongData, id: string, name: string): ScratchPad {
  return {
    id,
    name,
    regions: (d.regions ?? {}) as Record<string, Region[]>,
    midiClips: (d.midiClips ?? {}) as Record<string, ClipBase[]>,
    drumClips: (d.drumClips ?? {}) as Record<string, ClipBase[]>,
    sections: d.sections,
  };
}
/** Een pad in de gewone velden zetten. Elk spoor krijgt een lijst (anders vallen oude projecten terug op hun comp). */
function put(d: SongData, p: ScratchPad, trackIds: readonly string[]) {
  const regions: Record<string, Region[]> = { ...p.regions };
  for (const t of trackIds) regions[t] ??= [];
  d.regions = regions;
  d.midiClips = p.midiClips as never;
  d.drumClips = p.drumClips as never;
  d.sections = p.sections.length ? p.sections : [{ id: "pad", name: "Section A", bars: emptyBars(8) }];
}
const emptyBars = (n: number) => Array.from({ length: n }, () => ({ chord: "" }));

/** Naar plek `id` (de song of een pad). De getoonde inhoud gaat de bewaarplek in. */
export function switchPad(d: SongData, id: string, trackIds: readonly string[]): boolean {
  const cur = activePad(d);
  if (cur === id) return false;
  const stored = d.pads ?? [];
  const target = stored.find((p) => p.id === id);
  if (!target) return false;
  const curName = cur === SONG ? "Song" : (d.padName ?? cur);
  d.pads = [...stored.filter((p) => p.id !== id), take(d, cur, curName)];
  put(d, target, trackIds);
  if (id === SONG) {
    delete d.padActive;
    delete d.padName;
  } else {
    d.padActive = id;
    d.padName = target.name;
  }
  return true;
}

/** Een nieuwe lege pad (één deel van 8 maten), achteraan; geeft de id. */
export function createPad(d: SongData, id: string, name: string): string {
  d.pads = [...(d.pads ?? []), { id, name, regions: {}, midiClips: {}, drumClips: {}, sections: [{ id: `${id}-a`, name: "Section A", bars: emptyBars(8) }] }];
  d.padOrder = [...(d.padOrder ?? []), id];
  return id;
}

/** De volgende vrije naam: Pad 1, Pad 2, ... */
export function nextPadName(d: SongData): string {
  const have = new Set(padList(d).map((p) => p.name));
  for (let i = 1; ; i++) if (!have.has(`Pad ${i}`)) return `Pad ${i}`;
}

export function renamePad(d: SongData, id: string, name: string) {
  if (id === SONG) return;
  if (activePad(d) === id) d.padName = name;
  d.pads = (d.pads ?? []).map((p) => (p.id === id ? { ...p, name } : p));
}

/** Een pad weg (de song niet, en niet de getoonde: eerst wisselen). Het geluid blijft in het project. */
export function deletePad(d: SongData, id: string): boolean {
  if (id === SONG || activePad(d) === id) return false;
  d.pads = (d.pads ?? []).filter((p) => p.id !== id);
  d.padOrder = (d.padOrder ?? []).filter((x) => x !== id);
  return true;
}

/** Een kopie van pad (of de song) `from` als nieuwe pad. */
export function duplicatePad(d: SongData, from: string, id: string, name: string, newId: () => string): string | null {
  const src = activePad(d) === from ? take(d, from, "") : (d.pads ?? []).find((p) => p.id === from);
  if (!src) return null;
  const fresh = <X extends { id: string }>(m: Record<string, X[]>) => Object.fromEntries(Object.entries(m).map(([t, l]) => [t, l.map((x) => ({ ...x, id: newId() }))]));
  const copy: ScratchPad = structuredClone({ ...src, id, name });
  copy.regions = fresh(copy.regions);
  copy.midiClips = fresh(copy.midiClips);
  copy.drumClips = fresh(copy.drumClips);
  d.pads = [...(d.pads ?? []), copy];
  d.padOrder = [...(d.padOrder ?? []), id];
  return id;
}

/**
 * Stukken (sleutels `r:spoor:id` of `c:spoor:id`, uit wat nu getoond wordt) naar plek `to` kopiëren, op dezelfde maat,
 * met nieuwe id's. Wat daar lag blijft liggen (ze komen erbovenop, zoals plakken). Een plek die te kort is groeit.
 */
export function copyToPad(d: SongData, keys: readonly string[], to: string, newId: () => string, end: (x: Region | ClipBase) => number): number {
  if (to === activePad(d)) return 0;
  const target = (d.pads ?? []).find((p) => p.id === to);
  if (!target) return 0;
  let n = 0;
  let last = 0;
  for (const k of keys) {
    const [kind, tid, ...rest] = k.split(":");
    const id = rest.join(":");
    if (kind === "r") {
      const r = d.regions?.[tid]?.find((x) => x.id === id);
      if (!r) continue;
      target.regions = { ...target.regions, [tid]: [...(target.regions[tid] ?? []), { ...structuredClone(r), id: newId() }].sort((a, b) => a.start - b.start) };
      last = Math.max(last, end(r));
      n++;
    } else {
      const inMidi = d.midiClips?.[tid]?.find((x) => x.id === id);
      const inDrum = d.drumClips?.[tid]?.find((x) => x.id === id);
      const c = inMidi ?? inDrum;
      if (!c) continue;
      const field = inMidi ? "midiClips" : "drumClips";
      target[field] = { ...target[field], [tid]: [...(target[field][tid] ?? []), { ...structuredClone(c), id: newId() }].sort((a, b) => a.start - b.start) };
      last = Math.max(last, end(c));
      n++;
    }
  }
  // De plek groeit mee, zoals het stuk (growToFit): lege maten in het laatste deel.
  const have = target.sections.reduce((a, s) => a + s.bars.length, 0);
  const need = Math.ceil(last - 1e-6);
  if (need > have && target.sections.length) target.sections[target.sections.length - 1].bars.push(...emptyBars(need - have));
  return n;
}
