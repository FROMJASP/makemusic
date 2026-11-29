"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { checkPassword, claimOrphans, endSession, hashPassword, startSession, tooManyAttempts } from "@/lib/auth";

export interface AuthState {
  error?: "invalid" | "exists" | "short" | "email" | "busy";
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

export async function signOut() {
  await endSession();
  redirect("/login");
}
