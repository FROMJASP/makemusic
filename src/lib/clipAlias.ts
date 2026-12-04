// Clip aliases (zoals in Bitwig): gekoppelde kopieën van een MIDI-blok. Blokken met dezelfde `link` delen hun
// inhoud (noten, controllers, lusrondes); plek, lengte en offset blijven per blok. Elke bewerking gaat via
// `update()` in EditWindow, en daar zet `syncAliases` de inhoud van het blok dat veranderde in al zijn aliassen.
// Zo werkt het voor elke bewerking (piano roll, quantize, transforms, MIDI-effecten vastzetten) zonder dat die
// ervan weten. Zonder React; nagerekend in scripts/verify-clipalias.ts.

import type { MidiClip } from "./midi";

type Song = { midiClips?: Record<string, MidiClip[]> };

/** Wat aliassen delen. */
const SHARED = ["notes", "cc", "laps", "lap", "lapCc"] as const;
const content = (c: MidiClip) => JSON.stringify(SHARED.map((k) => c[k] ?? null));

let seq = 0;
export const linkId = () => `L${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Een alias van blok `c` direct erachter (of op `at`): dezelfde inhoud, een nieuwe id en dezelfde koppeling.
 * Geeft de nieuwe koppeling voor het origineel (als het er nog geen had) en de alias. De alias draagt `fresh` tot
 * `syncAliases` hem ziet: alleen zo'n nieuw blok houdt zijn koppeling (een gewone kopie van een alias wordt los).
 */
export function makeAlias(c: MidiClip, newId: string, at = c.start + c.bars): { original: MidiClip; alias: MidiClip } {
  const link = c.link ?? linkId();
  return { original: { ...c, link }, alias: { ...structuredClone(c), id: newId, start: at, link, fresh: true } };
}

/** Een blok los maken van zijn aliassen (de inhoud blijft zoals hij is). */
export function makeUnique(c: MidiClip): MidiClip {
  const out = { ...c };
  delete out.link;
  return out;
}

/** Hoeveel blokken (dit meegeteld) een koppeling delen, over alle sporen. */
export function aliasCount(song: Song, link: string | undefined): number {
  if (!link) return 0;
  let n = 0;
  for (const list of Object.values(song.midiClips ?? {})) for (const c of list) if (c.link === link) n++;
  return n;
}

/**
 * Na een bewerking (`prev` is de stand ervoor, `next` wordt aangepast):
 * - een nieuw blok met een koppeling zonder `fresh` (gewone kopie, knippen, plakken) wordt los;
 * - een koppeling met nog maar één blok verdwijnt;
 * - is de inhoud van een gekoppeld blok veranderd, dan krijgen al zijn aliassen die inhoud.
 */
export function syncAliases(prev: Song, next: Song): void {
  const before = new Map<string, MidiClip>();
  for (const list of Object.values(prev.midiClips ?? {})) for (const c of list) before.set(c.id, c);
  const groups = new Map<string, MidiClip[]>();
  for (const list of Object.values(next.midiClips ?? {})) {
    for (const c of list) {
      if (!c.link) {
        delete c.fresh;
        continue;
      }
      if (!before.has(c.id) && !c.fresh) {
        delete c.link;
        continue;
      }
      delete c.fresh;
      const g = groups.get(c.link);
      if (g) g.push(c);
      else groups.set(c.link, [c]);
    }
  }
  for (const g of groups.values()) {
    if (g.length < 2) {
      delete g[0].link;
      continue;
    }
    const src = g.find((c) => {
      const old = before.get(c.id);
      return old && content(old) !== content(c);
    });
    if (!src) continue;
    for (const c of g) {
      if (c === src) continue;
      for (const k of SHARED) {
        if (src[k] === undefined) delete c[k];
        else (c as unknown as Record<string, unknown>)[k] = structuredClone(src[k]);
      }
    }
  }
}
