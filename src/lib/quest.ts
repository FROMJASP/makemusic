import { Key } from "./theory";
import { spiritById, KEY_SPIRITS } from "@/content/keys";

/** Toonsoort uit een spirit-id, met de eerste als terugval. */
export function keyFromId(id: string | undefined): Key | null {
  if (!id) return null;
  return spiritById(id)?.key ?? null;
}

export function idFromKey(key: Key): string {
  return `${key.tonic}-${key.mode}`;
}

export function sameKey(a: Key, b: Key): boolean {
  return a.tonic === b.tonic && a.mode === b.mode;
}

export const DEFAULT_SPIRIT = KEY_SPIRITS[0];
