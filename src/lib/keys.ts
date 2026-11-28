// De 24 toonsoorten, gespeld zoals ze in de muziek gangbaar zijn: Db majeur en
// C# mineur, Eb mineur en F# majeur. Volgorde: per grondtoon majeur en mineur.

import type { Key } from "./theory";

const k = (tonic: string, mode: Key["mode"]): Key => ({ tonic, mode });

export const ALL_KEYS: Key[] = [
  k("C", "major"), k("C", "minor"),
  k("Db", "major"), k("C#", "minor"),
  k("D", "major"), k("D", "minor"),
  k("Eb", "major"), k("Eb", "minor"),
  k("E", "major"), k("E", "minor"),
  k("F", "major"), k("F", "minor"),
  k("F#", "major"), k("F#", "minor"),
  k("G", "major"), k("G", "minor"),
  k("Ab", "major"), k("Ab", "minor"),
  k("A", "major"), k("A", "minor"),
  k("Bb", "major"), k("Bb", "minor"),
  k("B", "major"), k("B", "minor"),
];

/** Een toonsoort als korte tekst voor formulieren en adressen: "F#-minor". */
export function keyId(key: Key): string {
  return `${key.tonic}-${key.mode}`;
}

export function keyFromId(id: string | null | undefined): Key | null {
  if (!id) return null;
  return ALL_KEYS.find((x) => keyId(x) === id) ?? null;
}

export function sameKey(a: Key, b: Key): boolean {
  return a.tonic === b.tonic && a.mode === b.mode;
}
