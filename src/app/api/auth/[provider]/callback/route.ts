// Terug van Google of Discord. Wie het is bepaalt bij wie je inlogt:
// 1. deze identiteit is al gekoppeld: bij dat account;
// 2. je was al ingelogd en wilde koppelen: aan dat account;
// 3. het geverifieerde e-mailadres hoort bij een account: daaraan koppelen;
// 4. anders een nieuw account, zonder wachtwoord.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { identities, users } from "@/db/schema";
import { claimOrphans, currentUser, startSession } from "@/lib/auth";
import { finish, isProvider, OAUTH_COOKIE, origin, type Pending } from "@/lib/oauth";

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const store = await cookies();
  let pending: Pending | null = null;
  try {
    pending = JSON.parse(store.get(OAUTH_COOKIE)?.value ?? "null");
  } catch {
    pending = null;
  }
  store.delete({ name: OAUTH_COOKIE, path: "/api/auth" });
  const code = q.get("code");
  if (!isProvider(provider) || !pending || pending.provider !== provider || !code || q.get("state") !== pending.state) {
    redirect(`/login?error=${q.get("error") === "access_denied" ? "denied" : "oauth"}`);
  }
  const who = await finish(provider, await origin(), code, pending);
  if (!who) redirect("/login?error=oauth");

  const [known] = await db
    .select({ userId: identities.userId })
    .from(identities)
    .where(and(eq(identities.provider, provider), eq(identities.subject, who.subject)));
  let userId = known?.userId;
  const me = pending.link ? await currentUser() : null;
  if (me && userId && userId !== me.id) redirect("/studio?linked=taken");
  if (!userId && me) userId = me.id;
  if (!userId && who.email) {
    const [byMail] = await db.select({ id: users.id }).from(users).where(eq(users.email, who.email));
    userId = byMail?.id;
  }
  if (!userId) {
    // Zonder geverifieerd e-mailadres een adres dat niet kan botsen en niet te mailen is.
    const email = who.email ?? `${provider}-${who.subject}@users.noreply.makemusic`;
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (taken) userId = taken.id;
    else {
      const [u] = await db.insert(users).values({ email, name: who.name.slice(0, 60), passwordHash: null }).returning({ id: users.id });
      userId = u.id;
      await claimOrphans(userId);
    }
  }
  if (!known) await db.insert(identities).values({ provider, subject: who.subject, userId, email: who.email }).onConflictDoNothing();
  if (!me) await startSession(userId);
  redirect(pending.next);
}
