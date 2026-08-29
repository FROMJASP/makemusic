"use server";

import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { emptySong, SongData } from "@/lib/song";
import { getChallenge } from "@/content/challenges";

export async function createSong(challengeId: string) {
  const challenge = getChallenge(challengeId);
  if (!challenge) throw new Error("Onbekende challenge");

  const [row] = await db
    .insert(songs)
    .values({
      challengeId,
      title: "Naamloos",
      data: emptySong(challenge.defaultKey),
    })
    .returning();

  redirect(`/song/${row.id}`);
}

export async function saveSong(id: string, title: string, data: SongData) {
  await db
    .update(songs)
    .set({ title, data, updatedAt: new Date() })
    .where(eq(songs.id, id));
  revalidatePath(`/song/${id}`);
}

export async function deleteSong(id: string, challengeId: string) {
  await db.delete(songs).where(eq(songs.id, id));
  redirect(`/challenge/${challengeId}`);
}
