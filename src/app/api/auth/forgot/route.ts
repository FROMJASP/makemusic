// Wachtwoord vergeten. POST { email }. Altijd hetzelfde antwoord, of het adres
// nu bestaat of niet, zodat niemand zo kan nagaan wie er een account heeft.
import { NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { passwordResets, users } from "@/db/schema";
import { tooManyAttempts } from "@/lib/auth";
import { bodyOf, fail, str } from "@/lib/authRoutes";
import { origin } from "@/lib/oauth";
import { sendMail, simpleMail } from "@/lib/mail";
import { getLang } from "@/i18n/server";
import { STUDIO } from "@/i18n/studio";

export async function POST(req: Request) {
  if (await tooManyAttempts()) return fail("busy", 429);
  const email = str((await bodyOf(req)).email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("email");
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (user) {
    const token = randomBytes(32).toString("base64url");
    const id = createHash("sha256").update(token).digest("hex");
    await db.insert(passwordResets).values({ id, userId: user.id, expiresAt: new Date(Date.now() + 3600_000) });
    const s = STUDIO[await getLang()];
    const url = `${await origin()}/login/reset?token=${token}`;
    const m = simpleMail({ heading: s.mailResetHeading, lines: s.mailResetLines, button: s.mailResetButton, url, footer: s.mailResetFooter });
    await sendMail({ to: email, subject: s.mailResetSubject, ...m });
  }
  return NextResponse.json({ sent: true });
}
