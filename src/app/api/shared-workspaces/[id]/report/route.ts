import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaceComments, sharedWorkspaceReports, sharedWorkspaces } from "@/db/schema";
import { plainText, REPORT_MAX } from "@/lib/workspaceShare";
import { fail, isId, readJson, reportBlocked, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

/**
 * Misbruik melden: de workspace zelf of een reactie (`commentId`). Eén melding per gebruiker per ding; vanaf
 * HIDE_AT_REPORTS meldingen verdwijnt het uit de galerij tot beheer kijkt.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) return fail("bad id", 400);
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const body = (await readJson(req)) as { commentId?: unknown; reason?: unknown } | null;
  if (!body) return fail("bad body", 400);
  const commentId = body.commentId === undefined ? 0 : Number(body.commentId);
  if (!Number.isSafeInteger(commentId) || commentId < 0) return fail("bad comment", 400);
  if (await reportBlocked(me.id)) return fail("slow down", 429);
  const reason = plainText(body.reason, REPORT_MAX, true);
  const ok = await db.transaction(async (tx) => {
    if (commentId) {
      const [c] = await tx.select({ id: sharedWorkspaceComments.id }).from(sharedWorkspaceComments).where(and(eq(sharedWorkspaceComments.id, commentId), eq(sharedWorkspaceComments.workspaceId, id)));
      if (!c) return false;
    } else {
      const [w] = await tx.select({ id: sharedWorkspaces.id }).from(sharedWorkspaces).where(eq(sharedWorkspaces.id, id));
      if (!w) return false;
    }
    const added = await tx.insert(sharedWorkspaceReports).values({ workspaceId: id, commentId, userId: me.id, reason }).onConflictDoNothing().returning({ id: sharedWorkspaceReports.id });
    if (added.length) {
      if (commentId) await tx.update(sharedWorkspaceComments).set({ reports: sql`${sharedWorkspaceComments.reports} + 1` }).where(eq(sharedWorkspaceComments.id, commentId));
      else await tx.update(sharedWorkspaces).set({ reports: sql`${sharedWorkspaces.reports} + 1` }).where(eq(sharedWorkspaces.id, id));
    }
    return true;
  });
  return ok ? NextResponse.json({ ok: true }) : fail("not found", 404);
}
