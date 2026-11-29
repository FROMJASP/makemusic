"use server";

// Projecten maken en weggooien vanuit het Dashboard van de studio.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/db";
import { songs, takes as takesTable } from "@/db/schema";
import { getLang } from "@/i18n/server";
import { projectFromForm } from "@/lib/newProject";
import type { SongData } from "@/lib/song";
import type { Take } from "@/db/schema";

export async function createProject(form: FormData) {
  const user = await requireUser();
  const p = projectFromForm(form, await getLang());
  if (!p) return;
  const [row] = await db.insert(songs).values({ userId: user.id, ...p }).returning({ id: songs.id });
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

/**
 * Projecten die zonder account op deze computer gemaakt zijn, naar je account.
 * Ze houden hun id's, en hun opnames ook, zodat alles wat ernaar verwijst
 * (regions, comp) blijft kloppen en het geluid op deze computer gevonden wordt.
 * Een id dat al van een ander is wordt overgeslagen.
 */
export async function adoptLocalProject(p: { id: string; title: string; challengeId: string; data: SongData; createdAt: string; updatedAt: string }, list: Take[]): Promise<boolean> {
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(p.id)) return false;
  const [have] = await db.select({ userId: songs.userId }).from(songs).where(eq(songs.id, p.id));
  if (have && have.userId !== user.id) return false;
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
  const rows = list
    .filter((t) => /^[0-9a-f-]{36}$/i.test(t.id))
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
  revalidatePath("/studio");
  return true;
}
