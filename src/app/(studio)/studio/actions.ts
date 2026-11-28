"use server";

// Projecten maken en weggooien vanuit het Dashboard van de studio.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { bars, FREE_PROJECT, SongData } from "@/lib/song";
import { keyFromId } from "@/lib/keys";
import { getChallenge } from "@/content/challenges";
import { getLang } from "@/i18n/server";
import { STUDIO } from "@/i18n/studio";

export async function createProject(form: FormData) {
  const user = await requireUser();
  const s = STUDIO[await getLang()];
  const key = keyFromId(String(form.get("key") ?? "")) ?? { tonic: "C", mode: "major" as const };
  const second = keyFromId(String(form.get("key2") ?? ""));
  const bpm = Math.max(30, Math.min(300, Math.round(Number(form.get("bpm")) || 92)));
  const challenge = getChallenge(String(form.get("challenge") ?? ""));
  // Een majeur-challenge in mineur klopt niet; het formulier biedt het niet aan,
  // en wie het toch stuurt krijgt het niet.
  if (challenge?.majorOnly && key.mode !== "major") return;
  const template = String(form.get("template") ?? "verse-chorus");
  const title = String(form.get("title") ?? "").trim() || (challenge ? challenge.text[await getLang()].title : s.untitled);

  const sections: SongData["sections"] =
    template === "empty"
      ? [{ id: "a", name: s.sectionA, bars: bars(16) }]
      : [
          { id: "verse", name: s.verse, bars: bars(8) },
          { id: "chorus", name: s.chorus, bars: bars(8) },
        ];
  const data: SongData = {
    key,
    bpm,
    sections,
    tracks: [{ id: crypto.randomUUID(), name: s.firstTrack, channel: 0, armed: false }],
    ...(challenge ? { questKeys: challenge.keySlots === 2 && second ? [key, second] : [key] } : {}),
  };
  const [row] = await db
    .insert(songs)
    .values({ userId: user.id, challengeId: challenge?.id ?? FREE_PROJECT, title: title.slice(0, 120), data })
    .returning({ id: songs.id });
  redirect(`/studio/${row.id}`);
}

export async function deleteProject(id: string) {
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await db.delete(songs).where(and(eq(songs.id, id), eq(songs.userId, user.id)));
  revalidatePath("/studio");
}

export async function renameProject(id: string, title: string) {
  const t = title.trim().slice(0, 120);
  const user = await requireUser();
  if (!t || !/^[0-9a-f-]{36}$/i.test(id)) return;
  await db.update(songs).set({ title: t, updatedAt: new Date() }).where(and(eq(songs.id, id), eq(songs.userId, user.id)));
}
