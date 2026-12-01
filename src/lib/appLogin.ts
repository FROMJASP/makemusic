// Inloggen in de desktop-app via de browser van het systeem (1-12-2026). Het
// venster van de app kan geen passkeys met je telefoon ("Make sure Bluetooth is
// on") en kent je Google-sessie niet; de gewone browser wel.
//
// 1. De app vraagt een koppeling: een geheim `id` (alleen de app kent het) en
//    een korte `code` die de app laat zien.
// 2. De app opent /login/app?code=... in de browser. Daar log je in zoals altijd
//    en bevestig je dat de app dezelfde code toont.
// 3. De app vraagt met zijn `id` of de koppeling bevestigd is; dan krijgt het
//    venster van de app een eigen sessie.
//
// De koppelingen staan tien minuten in het geheugen van de server. Na een deploy
// zijn ze weg; dan begin je opnieuw. Eén server per omgeving, dus dat volstaat.

import "server-only";
import { randomBytes, randomInt } from "node:crypto";

interface Pairing {
  id: string;
  code: string;
  userId: string | null;
  created: number;
}

const TTL = 10 * 60_000;
// Zonder verwarrende tekens (0/O, 1/I/L).
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const g = globalThis as unknown as { __ohmydawPairings?: Map<string, Pairing> };
const pairings = (g.__ohmydawPairings ??= new Map());

function sweep() {
  const now = Date.now();
  for (const [id, p] of pairings) if (now - p.created > TTL) pairings.delete(id);
}

export function normalizeCode(v: string | null | undefined): string {
  const c = String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 6 ? `${c.slice(0, 3)}-${c.slice(3)}` : "";
}

export function startPairing(): { id: string; code: string } {
  sweep();
  if (pairings.size > 5000) throw new Error("te veel koppelingen tegelijk");
  const id = randomBytes(24).toString("base64url");
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    code = `${code.slice(0, 3)}-${code.slice(3)}`;
  } while ([...pairings.values()].some((p) => p.code === code));
  pairings.set(id, { id, code, userId: null, created: Date.now() });
  return { id, code };
}

/** Of er een open koppeling met deze code is (voor de pagina in de browser). */
export function pairingExists(code: string): boolean {
  sweep();
  return [...pairings.values()].some((p) => p.code === code && !p.userId);
}

/** In de browser bevestigd: deze koppeling hoort bij dit account. */
export function confirmPairing(code: string, userId: string): boolean {
  sweep();
  const p = [...pairings.values()].find((x) => x.code === code && !x.userId);
  if (!p) return false;
  p.userId = userId;
  return true;
}

/** Voor de app: het account als de koppeling bevestigd is, en dan is hij op. */
export function takePairing(id: string): { status: "waiting" | "gone" } | { status: "ok"; userId: string } {
  sweep();
  const p = pairings.get(id);
  if (!p) return { status: "gone" };
  if (!p.userId) return { status: "waiting" };
  pairings.delete(id);
  return { status: "ok", userId: p.userId };
}
