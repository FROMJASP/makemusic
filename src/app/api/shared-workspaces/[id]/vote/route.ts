import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaces, sharedWorkspaceVotes } from "@/db/schema";
import { fail, isId, readJson, voteBlocked, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

/**
 * Stemmen of je stem terugnemen. Eén stem per gebruiker per workspace (de sleutel van de tabel); de teller gaat in
 * dezelfde transactie mee, dus twee keer klikken telt één keer.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) return fail("bad id", 400);
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const body = (await readJson(req)) as { on?: unknown } | null;
  if (!body || typeof body.on !== "boolean") return fail("bad body", 400);
  if (voteBlocked(me.id)) return fail("slow down", 429);
  const on = body.on;
  const out = await db.transaction(async (tx) => {
    const [ws] = await tx
      .select({ id: sharedWorkspaces.id, removed: sharedWorkspaces.removed, hidden: sharedWorkspaces.hidden, userId: sharedWorkspaces.userId })
      .from(sharedWorkspaces)
      .where(eq(sharedWorkspaces.id, id));
    if (!ws || ws.removed || (ws.hidden && ws.userId !== me.id)) return null;
    const changed = on
      ? await tx.insert(sharedWorkspaceVotes).values({ workspaceId: id, userId: me.id }).onConflictDoNothing().returning({ id: sharedWorkspaceVotes.workspaceId })
      : await tx.delete(sharedWorkspaceVotes).where(and(eq(sharedWorkspaceVotes.workspaceId, id), eq(sharedWorkspaceVotes.userId, me.id))).returning({ id: sharedWorkspaceVotes.workspaceId });
    const [row] = changed.length
      ? await tx
          .update(sharedWorkspaces)
          .set({ votes: sql`greatest(0, ${sharedWorkspaces.votes} + ${on ? 1 : -1})` })
          .where(eq(sharedWorkspaces.id, id))
          .returning({ votes: sharedWorkspaces.votes })
      : await tx.select({ votes: sharedWorkspaces.votes }).from(sharedWorkspaces).where(eq(sharedWorkspaces.id, id));
    return row;
  });
  if (!out) return fail("not found", 404);
  return NextResponse.json({ votes: out.votes, voted: on });
}
