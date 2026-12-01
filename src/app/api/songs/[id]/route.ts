import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import type { SongData } from "@/lib/song";

export const runtime = "nodejs";

/** Een project van je account, om het naar een map op deze computer te zetten. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const [row] = await db
    .select({ id: songs.id, title: songs.title, challengeId: songs.challengeId, data: songs.data, createdAt: songs.createdAt, updatedAt: songs.updatedAt })
    .from(songs)
    .where(and(eq(songs.id, id), eq(songs.userId, user.id)));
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
    .set({ title: body.title.slice(0, 120), data: body.data as SongData, updatedAt: new Date() })
    .where(and(eq(songs.id, id), eq(songs.userId, user.id)))
    .returning({ id: songs.id });
  if (!rows.length) return NextResponse.json({ error: "not yours" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
