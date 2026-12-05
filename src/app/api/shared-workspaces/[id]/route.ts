import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, lt } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaceComments, sharedWorkspaces, users } from "@/db/schema";
import { cleanSharedPayload, cleanShareMeta, displayName } from "@/lib/workspaceShare";
import { card, cardFields, fail, HIDE_AT_REPORTS, isId, readJson, votedBy, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

const COMMENTS_PAGE = 50;

/** Eén workspace om te proberen of te bewaren: de inhoud en de eerste reacties. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) return fail("bad id", 400);
  const me = await who();
  const [row] = await db
    .select({ ...cardFields, data: sharedWorkspaces.data, hidden: sharedWorkspaces.hidden, removed: sharedWorkspaces.removed, reports: sharedWorkspaces.reports })
    .from(sharedWorkspaces)
    .innerJoin(users, eq(users.id, sharedWorkspaces.userId))
    .where(eq(sharedWorkspaces.id, id));
  const mine = !!me && row?.userId === me.id;
  // Verborgen ziet alleen de maker, weggehaald alleen beheer.
  if (!row || (row.removed && !me?.admin) || (row.hidden && !mine && !me?.admin)) return fail("not found", 404);
  const comments = await db
    .select({ id: sharedWorkspaceComments.id, body: sharedWorkspaceComments.body, createdAt: sharedWorkspaceComments.createdAt, userId: sharedWorkspaceComments.userId, author: users.name })
    .from(sharedWorkspaceComments)
    .innerJoin(users, eq(users.id, sharedWorkspaceComments.userId))
    .where(and(eq(sharedWorkspaceComments.workspaceId, id), eq(sharedWorkspaceComments.removed, false), lt(sharedWorkspaceComments.reports, HIDE_AT_REPORTS)))
    .orderBy(asc(sharedWorkspaceComments.createdAt))
    .limit(COMMENTS_PAGE);
  const voted = me ? await votedBy(me.id, [id]) : new Set<string>();
  return NextResponse.json({
    ...card(row, voted, me?.id),
    // Wat uit de database komt gaat opnieuw door de schoonmaak: oude rijen volgen zo vanzelf nieuwe regels.
    data: cleanSharedPayload(row.data),
    hidden: row.hidden,
    removed: row.removed,
    reports: mine || me?.admin ? row.reports : undefined,
    admin: !!me?.admin,
    comments: comments.map((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
      author: displayName(c.author),
      mine: c.userId === me?.id,
      // De maker van de workspace en beheer mogen een reactie weghalen.
      canRemove: c.userId === me?.id || mine || !!me?.admin,
    })),
  });
}

/** De maker: naam, uitleg, verbergen of tonen. Beheer: weghalen en terugzetten (`removed`) en meldingen wissen. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) return fail("bad id", 400);
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const body = (await readJson(req)) as { name?: unknown; about?: unknown; looksLike?: unknown; hidden?: unknown; removed?: unknown; clearReports?: unknown; data?: unknown } | null;
  if (!body) return fail("bad body", 400);
  const [row] = await db.select({ userId: sharedWorkspaces.userId }).from(sharedWorkspaces).where(eq(sharedWorkspaces.id, id));
  if (!row) return fail("not found", 404);
  const mine = row.userId === me.id;
  if (!mine && !me.admin) return fail("not yours", 403);
  const set: Partial<typeof sharedWorkspaces.$inferInsert> = { updatedAt: new Date() };
  if (mine) {
    if (typeof body.hidden === "boolean") set.hidden = body.hidden;
    if (body.name !== undefined) {
      const meta = cleanShareMeta(body);
      if (!meta) return fail("name missing", 400);
      Object.assign(set, meta);
    }
    if (body.data !== undefined) {
      const data = cleanSharedPayload(body.data);
      if (!data) return fail("workspace not valid or too large", 400);
      set.data = data;
    }
  }
  if (me.admin) {
    if (typeof body.removed === "boolean") set.removed = body.removed;
    if (body.clearReports === true) set.reports = 0;
  }
  await db.update(sharedWorkspaces).set(set).where(eq(sharedWorkspaces.id, id));
  return NextResponse.json({ ok: true });
}

/** Weghalen: de maker of beheer. Stemmen, reacties en meldingen gaan mee (ON DELETE CASCADE). */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) return fail("bad id", 400);
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const done = await db
    .delete(sharedWorkspaces)
    .where(me.admin ? eq(sharedWorkspaces.id, id) : and(eq(sharedWorkspaces.id, id), eq(sharedWorkspaces.userId, me.id)))
    .returning({ id: sharedWorkspaces.id });
  return done.length ? NextResponse.json({ ok: true }) : fail("not found", 404);
}
