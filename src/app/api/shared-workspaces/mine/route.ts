import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaces, users } from "@/db/schema";
import { card, cardFields, fail, votedBy, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

/** Wat je zelf deelde, ook wat verborgen is (hoogstens LIMITS.total, dus geen pagina's nodig). */
export async function GET() {
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const rows = await db
    .select({ ...cardFields, hidden: sharedWorkspaces.hidden, removed: sharedWorkspaces.removed, reports: sharedWorkspaces.reports })
    .from(sharedWorkspaces)
    .innerJoin(users, eq(users.id, sharedWorkspaces.userId))
    .where(eq(sharedWorkspaces.userId, me.id))
    .orderBy(desc(sharedWorkspaces.createdAt))
    .limit(100);
  const voted = rows.length ? await votedBy(me.id, rows.map((r) => r.id)) : new Set<string>();
  return NextResponse.json({ items: rows.map((r) => ({ ...card(r, voted, me.id), hidden: r.hidden, removed: r.removed, reports: r.reports })), admin: me.admin });
}
