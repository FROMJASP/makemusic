import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaceComments, sharedWorkspaces } from "@/db/schema";
import { COMMENT_MAX, displayName, plainText } from "@/lib/workspaceShare";
import { commentBlocked, fail, isId, readJson, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

/** Een reactie plaatsen: alleen ingelogd, platte tekst tot 500 tekens, hoogstens 30 per uur. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) return fail("bad id", 400);
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const body = (await readJson(req)) as { body?: unknown } | null;
  const text = plainText(body?.body, COMMENT_MAX, true);
  if (!text) return fail("empty", 400);
  if (await commentBlocked(me.id)) return fail("slow down", 429);
  const out = await db.transaction(async (tx) => {
    const [ws] = await tx
      .select({ removed: sharedWorkspaces.removed, hidden: sharedWorkspaces.hidden, userId: sharedWorkspaces.userId })
      .from(sharedWorkspaces)
      .where(eq(sharedWorkspaces.id, id))
      .for("update");
    if (!ws || ws.removed || (ws.hidden && ws.userId !== me.id)) return null;
    const [c] = await tx.insert(sharedWorkspaceComments).values({ workspaceId: id, userId: me.id, body: text }).returning();
    await tx.update(sharedWorkspaces).set({ comments: sql`${sharedWorkspaces.comments} + 1` }).where(eq(sharedWorkspaces.id, id));
    return c;
  });
  if (!out) return fail("not found", 404);
  return NextResponse.json({ id: out.id, body: out.body, createdAt: out.createdAt.toISOString(), author: displayName(me.name), mine: true, canRemove: true });
}
