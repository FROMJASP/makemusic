import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import type { SongData } from "@/lib/song";
import { apply, validOps, type Op } from "@/lib/songPatch";

export const runtime = "nodejs";

/** Een project van je account: om te openen (de studio in de app) of naar een map op deze computer te zetten. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const [row] = await db.select().from(songs).where(and(eq(songs.id, id), eq(songs.userId, user.id)));
  if (!row) return NextResponse.json({ error: "not yours" }, { status: 404 });
  return NextResponse.json(row);
}

/**
 * Een project opslaan. Een gewone route en geen server action: een open venster
 * van vóór een deploy kan hier nog steeds opslaan (een server action van een
 * oudere build bestaat na de deploy niet meer, en dan bleef opslaan hangen).
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { title?: unknown; data?: unknown } | null;
  if (!body || typeof body.title !== "string" || typeof body.data !== "object" || !body.data) {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  const rows = await db
    .update(songs)
    .set({ title: body.title.slice(0, 120), data: body.data as SongData, version: sql`${songs.version} + 1`, updatedAt: new Date() })
    .where(and(eq(songs.id, id), eq(songs.userId, user.id)))
    .returning({ version: songs.version });
  if (!rows.length) return NextResponse.json({ error: "not yours" }, { status: 404 });
  return NextResponse.json({ ok: true, version: rows[0].version });
}

/** Zo groot mag een wijziging zijn; meer is het hele project sturen (PUT). */
const MAX_OPS = 20_000;
/**
 * Tot zoveel bewerkingen doet de database het zelf (`ohmydaw_patch`, drizzle/0008):
 * dan gaat het project niet heen en terug naar de server (2 MB: 137 ms naar ~30).
 * Elke bewerking kopieert daar het hele project, dus bij veel bewerkingen in Node.
 */
const SQL_OPS = 64;
/** Staat `ohmydaw_patch` in deze database? null: nog niet geprobeerd. */
let sqlPatch: boolean | null = null;

type Out = { status: 200 | 404 | 409; version?: number; reason?: string };

/** In de database; null als de functie er (nog) niet is. */
async function patchInDb(id: string, userId: string, base: number, force: boolean, title: string | undefined, ops: Op[]): Promise<Out | null> {
  try {
    const rows = await db
      .update(songs)
      .set({
        data: sql`ohmydaw_patch(${songs.data}, ${JSON.stringify(ops)}::jsonb)`,
        version: sql`${songs.version} + 1`,
        updatedAt: new Date(),
        ...(title !== undefined ? { title: title.slice(0, 120) } : {}),
      })
      .where(and(eq(songs.id, id), eq(songs.userId, userId), force ? undefined : eq(songs.version, base)))
      .returning({ version: songs.version });
    sqlPatch = true;
    if (rows.length) return { status: 200, version: rows[0].version };
    const [row] = await db.select({ version: songs.version }).from(songs).where(and(eq(songs.id, id), eq(songs.userId, userId)));
    if (!row) return { status: 404 };
    return { status: 409, version: row.version };
  } catch (e) {
    const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
    // 42883: de functie bestaat niet (migratie nog niet gedraaid): dan in Node.
    if (code === "42883") {
      sqlPatch = false;
      return null;
    }
    // P0001: ohmydaw_patch weigert een pad. Er is niets veranderd.
    if (code === "P0001") {
      const [row] = await db.select({ version: songs.version }).from(songs).where(and(eq(songs.id, id), eq(songs.userId, userId)));
      return row ? { status: 409, version: row.version, reason: "path" } : { status: 404 };
    }
    throw e;
  }
}

/** In Node: het project ophalen, toepassen, terugschrijven (veel bewerkingen, of zonder de functie). */
async function patchInNode(id: string, userId: string, base: number, force: boolean, title: string | undefined, ops: Op[]): Promise<Out> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ data: songs.data, version: songs.version })
      .from(songs)
      .where(and(eq(songs.id, id), eq(songs.userId, userId)))
      .for("update");
    if (!row) return { status: 404 as const };
    if (row.version !== base && !force) return { status: 409 as const, version: row.version };
    let data: SongData;
    try {
      data = apply(row.data, ops);
    } catch {
      return { status: 409 as const, version: row.version, reason: "path" };
    }
    if (!data || typeof data !== "object" || !Array.isArray(data.sections)) return { status: 409 as const, version: row.version, reason: "shape" };
    const [up] = await tx
      .update(songs)
      .set({ data, version: row.version + 1, updatedAt: new Date(), ...(title !== undefined ? { title: title.slice(0, 120) } : {}) })
      .where(eq(songs.id, id))
      .returning({ version: songs.version });
    return { status: 200 as const, version: up.version };
  });
}

/**
 * Opslaan met alleen de wijziging (src/lib/songPatch.ts): `{ base, title?, ops }`.
 * Alleen als `base` de versie is die hier staat; anders 409 met de huidige versie,
 * en dan voegt het scherm zijn wijziging op die versie toe of stuurt het geheel.
 * Een pad dat niet past is ook 409: nooit half opslaan. Met `force: true` (het venster
 * gaat dicht) telt de versie niet, alleen of de paden passen.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { base?: unknown; title?: unknown; ops?: unknown; force?: unknown } | null;
  if (!body || typeof body.base !== "number" || !validOps(body.ops) || body.ops.length > MAX_OPS || (body.title !== undefined && typeof body.title !== "string")) {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  const { base, ops } = body;
  const title = body.title as string | undefined;
  const force = body.force === true;
  const out = (ops.length <= SQL_OPS && sqlPatch !== false ? await patchInDb(id, user.id, base, force, title, ops) : null) ?? (await patchInNode(id, user.id, base, force, title, ops));
  if (out.status === 404) return NextResponse.json({ error: "not yours" }, { status: 404 });
  if (out.status === 409) return NextResponse.json({ error: "conflict", ...out }, { status: 409 });
  return NextResponse.json({ ok: true, version: out.version });
}

/** Een project van je account weggooien (Projects, ×). */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  await db.delete(songs).where(and(eq(songs.id, id), eq(songs.userId, user.id)));
  return NextResponse.json({ ok: true });
}
