// Accounts en sessies. Geen dienst van buiten: wachtwoorden worden met scrypt
// (ingebouwd in Node) gehasht met een eigen zout, en een sessie is een
// willekeurig token in een httpOnly-cookie waarvan alleen de sha256 in de
// database staat. De desktop-app (vanaf 0.32.0, eigen scherm) stuurt hetzelfde
// soort token als `Authorization: Bearer` mee in plaats van een cookie. Elke
// pagina en API-route die bij een project komt vraagt hier wie er ingelogd is;
// de proxy doet alleen CORS voor de app, niets met inloggen.

import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { identities, sessions, songs, users, type User } from "@/db/schema";
import { enabledProviders, type Provider } from "@/lib/oauth";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = "mm_session";
const SESSION_DAYS = 90;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt64, key64] = stored.split("$");
  if (kind !== "scrypt" || !salt64 || !key64) return false;
  const want = Buffer.from(key64, "base64");
  const got = await scrypt(password, Buffer.from(salt64, "base64"), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Een nieuwe sessie, zonder cookie: het token zelf (voor de app, die het in zijn eigen opslag bewaart). */
export async function createSessionToken(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({ id: tokenHash(token), userId, expiresAt });
  return { token, expiresAt };
}

/** Een nieuwe sessie voor iemand, en de cookie erbij. */
export async function startSession(userId: string) {
  const { token, expiresAt } = await createSessionToken(userId);
  const store = await cookies();
  const secure = (await headers()).get("x-forwarded-proto") === "https" || process.env.NODE_ENV === "production";
  store.set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", expires: expiresAt });
}

/** Het token van dit verzoek: de Authorization-header van de app, anders de cookie. */
async function requestToken(): Promise<string | null> {
  const auth = (await headers()).get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim() || null;
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function endSession() {
  const token = await requestToken();
  if (token) await db.delete(sessions).where(eq(sessions.id, tokenHash(token)));
  const store = await cookies();
  if (store.get(SESSION_COOKIE)) store.delete(SESSION_COOKIE);
}

/** Wie er ingelogd is, of null. Eén keer per verzoek opgezocht. */
export const currentUser = cache(async (): Promise<Pick<User, "id" | "email" | "name"> | null> => {
  const token = await requestToken();
  if (!token) return null;
  const [row] = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, tokenHash(token)), gt(sessions.expiresAt, new Date())));
  return row ?? null;
});

/** Voor pagina's: niet ingelogd is naar het inlogscherm, en daarna terug. */
export async function requireUser(back = "/studio") {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(back)}`);
  return user;
}

/**
 * Projecten van voor de accounts hebben geen eigenaar. Het eerste account dat
 * aangemaakt wordt krijgt ze, zodat er niets verloren gaat.
 */
export async function claimOrphans(userId: string) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(users);
  if (n !== 1) return;
  await db.update(songs).set({ userId }).where(isNull(songs.userId));
}

/** Is dit project van deze gebruiker? */
export async function ownsSong(userId: string, songId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(songId)) return false;
  const [row] = await db.select({ id: songs.id }).from(songs).where(and(eq(songs.id, songId), eq(songs.userId, userId)));
  return !!row;
}

// Te veel inlogpogingen vanaf één adres: even niet. Eenvoudig, in het geheugen
// van de server, en genoeg tegen raden.
const attempts = new Map<string, { n: number; until: number }>();
export async function tooManyAttempts(): Promise<boolean> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "local";
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || a.until < now) {
    attempts.set(ip, { n: 1, until: now + 10 * 60_000 });
    return false;
  }
  a.n += 1;
  return a.n > 12;
}

/** Wat de studio van je account laat zien: naam, e-mail en welke inlog van buiten gekoppeld is. */
export async function accountOf(user: Pick<User, "id" | "email" | "name">) {
  const linked = await db.select({ provider: identities.provider }).from(identities).where(eq(identities.userId, user.id));
  return {
    name: user.name,
    // Een account zonder geverifieerd adres heeft een nepadres; dat tonen we niet.
    email: user.email.endsWith("@users.noreply.makemusic") ? "" : user.email,
    linked: [...new Set(linked.map((l) => l.provider as Provider))],
    providers: enabledProviders(),
  };
}
