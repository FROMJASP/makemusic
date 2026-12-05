import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaceComments, sharedWorkspaces } from "@/db/schema";
import { fail, isId, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

/** Een reactie weghalen: wie hem schreef, de maker van de workspace, of beheer. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; cid: string }> }) {
  const { id, cid } = await params;
  const commentId = Number(cid);
  if (!isId(id) || !Number.isSafeInteger(commentId) || commentId <= 0) return fail("bad id", 400);
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const ok = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ author: sharedWorkspaceComments.userId, owner: sharedWorkspaces.userId, removed: sharedWorkspaceComments.removed })
      .from(sharedWorkspaceComments)
      .innerJoin(sharedWorkspaces, eq(sharedWorkspaces.id, sharedWorkspaceComments.workspaceId))
      .where(and(eq(sharedWorkspaceComments.id, commentId), eq(sharedWorkspaceComments.workspaceId, id)))
      .for("update");
    if (!row || row.removed) return false;
    if (row.author !== me.id && row.owner !== me.id && !me.admin) return false;
    await tx.update(sharedWorkspaceComments).set({ removed: true }).where(eq(sharedWorkspaceComments.id, commentId));
    await tx.update(sharedWorkspaces).set({ comments: sql`greatest(0, ${sharedWorkspaces.comments} - 1)` }).where(eq(sharedWorkspaces.id, id));
    return true;
  });
  return ok ? NextResponse.json({ ok: true }) : fail("not found", 404);
}
