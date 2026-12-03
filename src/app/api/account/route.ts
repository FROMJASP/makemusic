// Je account. GET: wie er ingelogd is (of null) en welke inlogs van buiten aan
// staan; zo haalt het scherm in de app op wat de server-pagina's meegaven.
// DELETE: je account weg, door jezelf (Setup > Delete my account).
import { NextResponse } from "next/server";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { songs, takes, users } from "@/db/schema";
import { accountOf, currentUser, endSession } from "@/lib/auth";
import { enabledProviders } from "@/lib/oauth";
import { takesDir } from "@/lib/storage";

export async function GET() {
  const user = await currentUser();
  return NextResponse.json({ account: user ? await accountOf(user) : null, providers: enabledProviders() });
}

/**
 * Het account, de gekoppelde inlogs, de voorkeuren en alle projecten en takes op
 * de server gaan weg (ON DELETE CASCADE). Oude opnames die nog op de server
 * stonden ("server"-takes) ook. Projectmappen op je eigen computer raakt de
 * server nooit.
 */
export async function DELETE() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  const files = await db
    .select({ file: takes.file })
    .from(takes)
    .innerJoin(songs, eq(takes.songId, songs.id))
    .where(and(eq(songs.userId, user.id), eq(takes.storage, "server")));
  await db.delete(users).where(eq(users.id, user.id));
  for (const f of files) {
    if (f.file) await unlink(path.join(takesDir(), path.basename(f.file))).catch(() => {});
  }
  await endSession();
  console.log(`[account] deleted ${user.id}`);
  return NextResponse.json({ ok: true });
}
