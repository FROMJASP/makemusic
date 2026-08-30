import { NextRequest, NextResponse } from "next/server";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/db";
import { takes } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import { ensureTakesDir } from "@/lib/storage";

export const runtime = "nodejs";

/** De opnames bij een stuk. Nodig omdat het questscherm nog geen stuk kent. */
export async function GET(req: NextRequest) {
  const songId = req.nextUrl.searchParams.get("songId");
  if (!songId) return NextResponse.json([]);
  const rows = await db
    .select()
    .from(takes)
    .where(eq(takes.songId, songId))
    .orderBy(asc(takes.createdAt));
  return NextResponse.json(rows);
}

/** Een opname binnenhalen: bestand op schijf, gegevens in de database. */
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const songId = String(form.get("songId") ?? "");
  const name = String(form.get("name") ?? "Take");
  const startBar = Number(form.get("startBar") ?? 0);
  const durationMs = Number(form.get("durationMs") ?? 0);
  const barCount = Number(form.get("barCount") ?? 0);
  const bpm = Number(form.get("bpm") ?? 92);
  const lap = Number(form.get("lap") ?? 0);
  const trackId = String(form.get("trackId") ?? "");
  const blob = form.get("audio");

  if (!songId || !(blob instanceof Blob)) {
    return NextResponse.json({ error: "songId en audio zijn verplicht" }, { status: 400 });
  }

  const dir = await ensureTakesDir();
  const ext = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "mp4" : "webm";
  const file = `${randomUUID()}.${ext}`;
  await writeFile(path.join(dir, file), Buffer.from(await blob.arrayBuffer()));

  const [row] = await db
    .insert(takes)
    .values({
      songId,
      name,
      file,
      mime: blob.type || "audio/webm",
      durationMs: Math.round(durationMs),
      startBar: Math.round(startBar),
      barCount: Math.round(barCount),
      bpm: Math.round(bpm),
      lap: Math.round(lap),
      trackId,
    })
    .returning();

  return NextResponse.json(row);
}
