import { NextRequest, NextResponse } from "next/server";
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { takes } from "@/db/schema";
import { takesDir } from "@/lib/storage";

export const runtime = "nodejs";

async function findTake(id: string) {
  const [row] = await db.select().from(takes).where(eq(takes.id, id));
  return row;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await findTake(id);
  if (!row) return new NextResponse("niet gevonden", { status: 404 });
  // Staat het geluid op de computer van de speler, dan hebben wij het niet.
  if (!row.file) return new NextResponse("staat lokaal", { status: 404 });

  const data = await readFile(path.join(takesDir(), row.file));
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": row.mime,
      "Content-Length": String(data.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await findTake(id);
  if (!row) return new NextResponse("niet gevonden", { status: 404 });

  await db.delete(takes).where(eq(takes.id, id));
  try {
    if (row.file) await unlink(path.join(takesDir(), row.file));
  } catch {
    // bestand al weg; de rij is wat telt
  }
  return NextResponse.json({ ok: true });
}
