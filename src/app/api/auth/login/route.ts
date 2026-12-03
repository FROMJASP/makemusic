// Inloggen met e-mail en wachtwoord. POST { email, password, token? }
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { checkPassword, tooManyAttempts } from "@/lib/auth";
import { bodyOf, fail, signedIn, str } from "@/lib/authRoutes";

export async function POST(req: Request) {
  if (await tooManyAttempts()) return fail("busy", 429);
  const b = await bodyOf(req);
  const email = str(b.email).trim().toLowerCase();
  const password = str(b.password);
  const [user] = email ? await db.select().from(users).where(eq(users.email, email)) : [];
  if (!user || !user.passwordHash || !(await checkPassword(password, user.passwordHash))) return fail("invalid", 401);
  return signedIn(user.id, b.token === true);
}
