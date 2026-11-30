import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import { cleanLayout } from "@/lib/layout";

export const runtime = "nodejs";

/** De voorkeuren van wie ingelogd is (nu: de indeling van de studio). */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const [row] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, user.id));
  return NextResponse.json({ layout: row?.prefs?.layout ?? null });
}

export async function PUT(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { layout?: unknown } | null;
  if (!body?.layout) return NextResponse.json({ error: "bad body" }, { status: 400 });
  // Alleen wat klopt komt erin, en nooit meer dan een paar honderd bytes.
  const layout = cleanLayout(body.layout);
  const [row] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, user.id));
  await db.update(users).set({ prefs: { ...(row?.prefs ?? {}), layout } }).where(eq(users.id, user.id));
  return NextResponse.json({ ok: true });
}
