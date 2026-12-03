// Een nieuw wachtwoord met de link uit de mail. POST { token, password }.
// Daarna zijn alle oude sessies weg en ben je ingelogd (cookie).
import { createHash } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { passwordResets, sessions, users } from "@/db/schema";
import { hashPassword, tooManyAttempts } from "@/lib/auth";
import { bodyOf, fail, signedIn, str } from "@/lib/authRoutes";

export async function POST(req: Request) {
  if (await tooManyAttempts()) return fail("busy", 429);
  const b = await bodyOf(req);
  const password = str(b.password);
  if (password.length < 8) return fail("short");
  const id = createHash("sha256").update(str(b.token)).digest("hex");
  const [row] = await db
    .select({ userId: passwordResets.userId })
    .from(passwordResets)
    .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date())));
  if (!row) return fail("expired");
  await db.update(passwordResets).set({ usedAt: new Date() }).where(eq(passwordResets.id, id));
  await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, row.userId));
  await db.delete(sessions).where(eq(sessions.userId, row.userId));
  return signedIn(row.userId, false);
}
