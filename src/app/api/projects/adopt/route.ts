// Projecten die zonder account op deze computer gemaakt zijn, naar je account.
// POST { project, takes }. Ze houden hun id's, en hun opnames ook, zodat alles
// wat ernaar verwijst (regions, comp) blijft kloppen en het geluid op deze
// computer gevonden wordt. Een id dat al van een ander is wordt overgeslagen.
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { songs, takes as takesTable, type Take } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import type { SongData } from "@/lib/song";

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { project?: { id: string; title: string; challengeId: string; data: SongData; createdAt: string; updatedAt: string }; takes?: Take[] } | null;
  const p = body?.project;
  if (!p || !UUID.test(String(p.id)) || !p.data || typeof p.data !== "object") return NextResponse.json({ ok: false }, { status: 400 });
  const [have] = await db.select({ userId: songs.userId }).from(songs).where(eq(songs.id, p.id));
  if (have && have.userId !== user.id) return NextResponse.json({ ok: false });
  if (!have) {
    await db.insert(songs).values({
      id: p.id,
      userId: user.id,
      challengeId: String(p.challengeId).slice(0, 60),
      title: String(p.title).slice(0, 120),
      data: p.data,
      createdAt: new Date(p.createdAt),
      updatedAt: new Date(p.updatedAt),
    });
  }
  const rows = (Array.isArray(body?.takes) ? body.takes : [])
    .filter((t) => UUID.test(String(t.id)))
    .map((t) => ({
      id: t.id,
      songId: p.id,
      name: String(t.name).slice(0, 120),
      storage: "local",
      file: "",
      mime: String(t.mime).slice(0, 60),
      durationMs: Math.round(Number(t.durationMs) || 0),
      offsetMs: Math.round(Number(t.offsetMs) || 0),
      startBar: Math.round(Number(t.startBar) || 0),
      barCount: Math.round(Number(t.barCount) || 0),
      bpm: Math.round(Number(t.bpm) || 92),
      lap: Math.round(Number(t.lap) || 0),
      trackId: String(t.trackId ?? ""),
      createdAt: new Date(t.createdAt),
    }));
  if (rows.length) await db.insert(takesTable).values(rows).onConflictDoNothing();
  return NextResponse.json({ ok: true });
}
