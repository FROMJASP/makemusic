import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaceComments, sharedWorkspaceReports, sharedWorkspaces } from "@/db/schema";
import { fail, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

/** Beheer: de laatste meldingen, met waar ze over gaan. Alleen voor `users.role = 'admin'`. */
export async function GET() {
  const me = await who();
  if (!me) return fail("not signed in", 401);
  if (!me.admin) return fail("not allowed", 403);
  const rows = await db
    .select({
      id: sharedWorkspaceReports.id,
      workspaceId: sharedWorkspaceReports.workspaceId,
      commentId: sharedWorkspaceReports.commentId,
      reason: sharedWorkspaceReports.reason,
      createdAt: sharedWorkspaceReports.createdAt,
      name: sharedWorkspaces.name,
      removed: sharedWorkspaces.removed,
      reports: sharedWorkspaces.reports,
      comment: sql<string | null>`(select ${sharedWorkspaceComments.body} from ${sharedWorkspaceComments} where ${sharedWorkspaceComments.id} = ${sharedWorkspaceReports.commentId})`,
    })
    .from(sharedWorkspaceReports)
    .innerJoin(sharedWorkspaces, eq(sharedWorkspaces.id, sharedWorkspaceReports.workspaceId))
    .orderBy(desc(sharedWorkspaceReports.createdAt))
    .limit(100);
  return NextResponse.json({ items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) });
}
