"use server";

import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { passwordResets, sessions, songs, takes, users } from "@/db/schema";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { takesDir } from "@/lib/storage";
import { checkPassword, claimOrphans, currentUser, endSession, hashPassword, startSession, tooManyAttempts } from "@/lib/auth";
import { origin } from "@/lib/oauth";
import { sendMail, simpleMail } from "@/lib/mail";
import { getLang } from "@/i18n/server";
import { STUDIO } from "@/i18n/studio";

export interface AuthState {
  error?: "invalid" | "exists" | "short" | "email" | "busy" | "expired";
  sent?: boolean;
}

/** Alleen terug naar een pagina van onszelf, nooit naar een ander adres. */
function safeNext(v: FormDataEntryValue | null): string {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : "/studio";
}

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  if (await tooManyAttempts()) return { error: "busy" };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const [user] = await db.select().from(users).where(eq(users.email, email));
  if (!user || !user.passwordHash || !(await checkPassword(password, user.passwordHash))) return { error: "invalid" };
  await startSession(user.id);
  redirect(safeNext(form.get("next")));
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  if (await tooManyAttempts()) return { error: "busy" };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "email" };
  if (password.length < 8) return { error: "short" };
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (taken) return { error: "exists" };
  const [user] = await db.insert(users).values({ email, name, passwordHash: await hashPassword(password) }).returning({ id: users.id });
  await claimOrphans(user.id);
  await startSession(user.id);
  redirect(safeNext(form.get("next")));
}

/**
 * Je account weg, door jezelf: het account, de gekoppelde inlogs, de voorkeuren
 * en alle projecten en takes op de server (de tabellen ruimen mee op via ON DELETE
 * CASCADE). Oude opnames die nog op de server stonden ("server"-takes) gaan ook weg.
 * Projectmappen en opnames op je eigen computer raakt de server nooit.
 */
export async function deleteAccount(): Promise<{ ok: boolean }> {
  const user = await currentUser();
  if (!user) return { ok: false };
  const files = await db
    .select({ file: takes.file })
    .from(takes)
    .innerJoin(songs, eq(takes.songId, songs.id))
    .where(and(eq(songs.userId, user.id), eq(takes.storage, "server")));
  await db.delete(users).where(eq(users.id, user.id));
  for (const f of files) {
    if (f.file) await unlink(path.join(takesDir(), path.basename(f.file))).catch(() => {});
  }
  await endSession();
  console.log(`[account] deleted ${user.id}`);
  return { ok: true };
}

export async function signOut() {
  await endSession();
  redirect("/login");
}

const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

/**
 * Wachtwoord vergeten: altijd hetzelfde antwoord, of het adres nu bestaat of
 * niet, zodat niemand zo kan nagaan wie er een account heeft.
 */
export async function requestReset(_: AuthState, form: FormData): Promise<AuthState> {
  if (await tooManyAttempts()) return { error: "busy" };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "email" };
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (user) {
    const token = randomBytes(32).toString("base64url");
    await db.insert(passwordResets).values({ id: tokenHash(token), userId: user.id, expiresAt: new Date(Date.now() + 3600_000) });
    const s = STUDIO[await getLang()];
    const url = `${await origin()}/login/reset?token=${token}`;
    const m = simpleMail({ heading: s.mailResetHeading, lines: s.mailResetLines, button: s.mailResetButton, url, footer: s.mailResetFooter });
    await sendMail({ to: email, subject: s.mailResetSubject, ...m });
  }
  return { sent: true };
}

/** Een nieuw wachtwoord met de link uit de mail. Daarna zijn alle oude sessies weg. */
export async function resetPassword(_: AuthState, form: FormData): Promise<AuthState> {
  if (await tooManyAttempts()) return { error: "busy" };
  const token = String(form.get("token") ?? "");
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "short" };
  const id = tokenHash(token);
  const [row] = await db
    .select({ userId: passwordResets.userId })
    .from(passwordResets)
    .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date())));
  if (!row) return { error: "expired" };
  await db.update(passwordResets).set({ usedAt: new Date() }).where(eq(passwordResets.id, id));
  await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, row.userId));
  await db.delete(sessions).where(eq(sessions.userId, row.userId));
  await startSession(row.userId);
  redirect("/studio");
}
