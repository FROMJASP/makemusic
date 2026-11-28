"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { SongData } from "@/lib/song";
import { currentUser } from "@/lib/auth";

/**
 * Het project opslaan (de studio doet dit vanzelf na elke wijziging). Alleen
 * je eigen project; van een ander verandert er niets.
 */
export async function upsertSong(id: string | null, challengeId: string, title: string, data: SongData): Promise<string> {
  const user = await currentUser();
  if (!user) throw new Error("niet ingelogd");
  if (id) {
    await db
      .update(songs)
      .set({ title: title.slice(0, 120), data, updatedAt: new Date() })
      .where(and(eq(songs.id, id), eq(songs.userId, user.id)));
    return id;
  }
  const [row] = await db.insert(songs).values({ userId: user.id, challengeId, title, data }).returning({ id: songs.id });
  return row.id;
}
