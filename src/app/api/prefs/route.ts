import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import { cleanLayout } from "@/lib/layout";
import { cleanSync, mergeWorkspaces } from "@/lib/workspaceClean";

export const runtime = "nodejs";

/** De voorkeuren van wie ingelogd is: de indeling van de studio en de eigen workspaces. */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const [row] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, user.id));
  return NextResponse.json({ layout: row?.prefs?.layout ?? null, workspaces: row?.prefs?.workspaces ?? null });
}

export async function PUT(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { layout?: unknown; workspaces?: unknown } | null;
  if (!body?.layout && !body?.workspaces) return NextResponse.json({ error: "bad body" }, { status: 400 });
  // Alleen wat klopt komt erin. Workspaces worden samengevoegd met wat er al staat,
  // zodat twee computers die tegelijk iets bewaren niets van elkaar weggooien.
  const out = await db.transaction(async (tx) => {
    const [row] = await tx.select({ prefs: users.prefs }).from(users).where(eq(users.id, user.id)).for("update");
    const prefs = { ...(row?.prefs ?? {}) };
    if (body.layout) prefs.layout = cleanLayout(body.layout);
    if (body.workspaces) prefs.workspaces = mergeWorkspaces(cleanSync(prefs.workspaces), cleanSync(body.workspaces));
    await tx.update(users).set({ prefs }).where(eq(users.id, user.id));
    return prefs;
  });
  return NextResponse.json({ ok: true, workspaces: out.workspaces ?? null });
}
