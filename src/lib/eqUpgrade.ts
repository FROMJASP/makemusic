// Een project van voor 0.176.0 bij openen: elke EQ met vijf knoppen wordt een EQ met acht banden (eq.ts), die
// precies hetzelfde klinkt. Een bevroren spoor blijft geldig: zijn sleutel wordt opnieuw uitgerekend als hij bij de
// oude stand hoorde (het geluid is gelijk, alleen de namen van de parameters veranderden).

import { upgradeEq } from "./eq";
import { freezeKey } from "./nativeSpec";
import type { SongData } from "./song";

export function upgradeEqSong(d: SongData): boolean {
  const frozen = (d.tracks ?? []).filter((t) => t.freeze).map((t) => ({ t, was: freezeKey(d, t) }));
  if (!upgradeEq(d as Parameters<typeof upgradeEq>[0])) return false;
  for (const { t, was } of frozen) if (t.freeze && t.freeze.key === was) t.freeze = { ...t.freeze, key: freezeKey(d, t) };
  return true;
}
