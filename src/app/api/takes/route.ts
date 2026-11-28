import { NextRequest, NextResponse } from "next/server";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/db";
import { takes } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import { ensureTakesDir } from "@/lib/storage";
import { currentUser, ownsSong } from "@/lib/auth";

export const runtime = "nodejs";

/** De opnames bij een stuk. Nodig omdat het questscherm nog geen stuk kent. */
export async function GET(req: NextRequest) {
  const songId = req.nextUrl.searchParams.get("songId");
  const user = await currentUser();
  if (!songId || !user || !(await ownsSong(user.id, songId))) return NextResponse.json([]);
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
  const offsetMs = Number(form.get("offsetMs") ?? 0);
  const blob = form.get("audio");
  const mime = String(form.get("mime") ?? "");

  if (!songId) {
    return NextResponse.json({ error: "songId is verplicht" }, { status: 400 });
  }
  const user = await currentUser();
  if (!user || !(await ownsSong(user.id, songId))) {
    return NextResponse.json({ error: "niet van jou" }, { status: 403 });
  }

  // Zonder geluid erbij staat de opname op de computer van de speler zelf. Dan
  // bewaren we hier alleen waar hij hoort te liggen, en geen enkele byte audio.
  let file = "";
  if (blob instanceof Blob) {
    const dir = await ensureTakesDir();
    const ext = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "mp4" : "webm";
    file = `${randomUUID()}.${ext}`;
    await writeFile(path.join(dir, file), Buffer.from(await blob.arrayBuffer()));
  }

  const [row] = await db
    .insert(takes)
    .values({
      songId,
      name,
      storage: file ? "server" : "local",
      file,
      mime: (blob instanceof Blob ? blob.type : mime) || "audio/webm",
      durationMs: Math.round(durationMs),
      startBar: Math.round(startBar),
      barCount: Math.round(barCount),
      bpm: Math.round(bpm),
      lap: Math.round(lap),
      trackId,
      offsetMs: Math.round(offsetMs),
    })
    .returning();

  return NextResponse.json(row);
}
