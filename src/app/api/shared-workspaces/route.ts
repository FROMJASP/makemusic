import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, ilike, lt, or, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaces, users } from "@/db/schema";
import { cleanSharedPayload, cleanShareMeta, decodeCursor, encodeCursor, LOOKS, PAGE_SIZE, plainText, previewOf, type LooksLike } from "@/lib/workspaceShare";
import { card, cardFields, fail, HIDE_AT_REPORTS, readJson, shareBlocked, votedBy, who } from "@/lib/sharedWorkspacesServer";

export const runtime = "nodejs";

/**
 * De galerij: 30 tegelijk, populair (stemmen) of nieuw, met een cursor in plaats van een offset. Kijken mag zonder
 * account; met een account staat erbij of je al gestemd hebt.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const sort = q.get("sort") === "new" ? "new" : "popular";
  const like = LOOKS.includes(q.get("like") as LooksLike) ? (q.get("like") as LooksLike) : null;
  const search = plainText(q.get("q") ?? "", 40).replace(/[%_\\]/g, "");
  const cur = decodeCursor(q.get("cursor"));
  const me = await who();

  const where: SQL[] = [eq(sharedWorkspaces.hidden, false), eq(sharedWorkspaces.removed, false), lt(sharedWorkspaces.reports, HIDE_AT_REPORTS)];
  if (like) where.push(eq(sharedWorkspaces.looksLike, like));
  if (search) where.push(ilike(sharedWorkspaces.name, `%${search}%`));
  if (cur) {
    const at = new Date(cur.at);
    where.push(
      sort === "new"
        ? or(lt(sharedWorkspaces.createdAt, at), and(eq(sharedWorkspaces.createdAt, at), lt(sharedWorkspaces.id, cur.id)))!
        : or(
            lt(sharedWorkspaces.votes, cur.votes),
            and(eq(sharedWorkspaces.votes, cur.votes), lt(sharedWorkspaces.createdAt, at)),
            and(eq(sharedWorkspaces.votes, cur.votes), eq(sharedWorkspaces.createdAt, at), lt(sharedWorkspaces.id, cur.id)),
          )!,
    );
  }
  const order = sort === "new" ? [desc(sharedWorkspaces.createdAt), desc(sharedWorkspaces.id)] : [desc(sharedWorkspaces.votes), desc(sharedWorkspaces.createdAt), desc(sharedWorkspaces.id)];
  const rows = await db
    .select(cardFields)
    .from(sharedWorkspaces)
    .innerJoin(users, eq(users.id, sharedWorkspaces.userId))
    .where(and(...where))
    .orderBy(...order)
    .limit(PAGE_SIZE + 1);
  const page = rows.slice(0, PAGE_SIZE);
  const voted = me && page.length ? await votedBy(me.id, page.map((r) => r.id)) : new Set<string>();
  const last = page[page.length - 1];
  return NextResponse.json({
    items: page.map((r) => card(r, voted, me?.id)),
    next: rows.length > PAGE_SIZE && last ? encodeCursor({ votes: last.votes, at: last.createdAt.toISOString(), id: last.id }) : null,
  });
}

/** Een workspace delen: alleen ingelogd, alleen schoongemaakt, binnen de limieten. */
export async function POST(req: NextRequest) {
  const me = await who();
  if (!me) return fail("not signed in", 401);
  const body = (await readJson(req)) as { name?: unknown; about?: unknown; looksLike?: unknown; data?: unknown } | null;
  if (!body) return fail("bad body", 400);
  const meta = cleanShareMeta(body);
  if (!meta) return fail("name missing", 400);
  const data = cleanSharedPayload(body.data);
  if (!data) return fail("workspace not valid or too large", 400);
  const blocked = await shareBlocked(me.id);
  if (blocked) return fail(blocked, 429);
  const [row] = await db
    .insert(sharedWorkspaces)
    .values({ userId: me.id, name: meta.name, about: meta.about, looksLike: meta.looksLike, data, preview: previewOf(data) })
    .returning({ id: sharedWorkspaces.id });
  return NextResponse.json({ id: row.id });
}
