"use server";

import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SongData } from "@/lib/song";

/**
 * Slaat op, en maakt de song aan als hij nog niet bestond. Zo kun je op een
 * challenge-pagina meteen beginnen: de song ontstaat op het moment dat je
 * je eerste akkoord neerzet, niet doordat je op een knop drukt.
 */
export async function upsertSong(
  id: string | null,
  challengeId: string,
  title: string,
  data: SongData,
): Promise<string> {
  if (id) {
    await db.update(songs).set({ title, data, updatedAt: new Date() }).where(eq(songs.id, id));
    revalidatePath(`/song/${id}`);
    return id;
  }
  const [row] = await db.insert(songs).values({ challengeId, title, data }).returning();
  revalidatePath(`/challenge/${challengeId}`);
  return row.id;
}

export async function deleteSong(id: string, challengeId: string) {
  await db.delete(songs).where(eq(songs.id, id));
  redirect(`/challenge/${challengeId}`);
}
