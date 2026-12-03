// Een account maken. POST { email, password, name, token? }
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { claimOrphans, hashPassword, tooManyAttempts } from "@/lib/auth";
import { bodyOf, fail, signedIn, str } from "@/lib/authRoutes";

export async function POST(req: Request) {
  if (await tooManyAttempts()) return fail("busy", 429);
  const b = await bodyOf(req);
  const email = str(b.email).trim().toLowerCase();
  const password = str(b.password);
  const name = str(b.name).trim().slice(0, 60);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("email");
  if (password.length < 8) return fail("short");
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (taken) return fail("exists", 409);
  const [user] = await db.insert(users).values({ email, name, passwordHash: await hashPassword(password) }).returning({ id: users.id });
  await claimOrphans(user.id);
  return signedIn(user.id, b.token === true);
}
