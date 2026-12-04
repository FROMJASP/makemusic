// Slip op een drumblok (lijst van de coördinator, punt 4; MIDI-blokken hebben het in MidiClip.tsx): met de slip-toetsen
// (mouseMods.ts, standaard Alt+Cmd) in het midden slepen schuift het patroon binnen dezelfde randen, het blok blijft
// staan. Een patroon herhaalt zich, dus de offset loopt rond binnen één patroonlengte. Geen React: scripts/verify-clipslip.ts.

import { contentShift, type ClipBase } from "./drums";
import type { TimeMap } from "./tempoMap";

/**
 * Het patroon `d` maten met de muis mee (rechts slepen: het patroon schuift naar rechts, dus de offset wordt kleiner).
 * `len` is de lengte van het patroon in patroonmaten; de offset blijft tussen 0 en `len`.
 */
export function slipPattern<C extends ClipBase>(c: C, d: number, len: number, map: TimeMap): C {
  const raw = (c.offset ?? 0) - contentShift(map, c.start, c.start + d);
  const off = len > 0 ? ((raw % len) + len) % len : Math.max(0, raw);
  return { ...c, offset: Math.abs(off) < 1e-9 || Math.abs(off - len) < 1e-9 ? 0 : off };
}
