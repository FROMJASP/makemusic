import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { songs, takes as takesTable } from "@/db/schema";
import { getDict } from "@/i18n/server";
import { EditWindow, ChallengeInfo } from "@/components/studio/EditWindow";
import { getChallenge } from "@/content/challenges";

export const dynamic = "force-dynamic";

export default async function StudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { lang } = await getDict();
  const [song] = await db.select().from(songs).where(eq(songs.id, id));
  if (!song) notFound();
  const takes = await db.select().from(takesTable).where(eq(takesTable.songId, song.id)).orderBy(asc(takesTable.createdAt));
  // Een challenge rekent zijn eisen uit de gekozen toonsoort(en), die in het stuk staan.
  const c = getChallenge(song.challengeId);
  const keys = song.data.questKeys ?? [song.data.key];
  const challenge: ChallengeInfo | null = c ? { ...c.text[lang], constraints: c.constraints(keys[0], keys[1]) } : null;
  return <EditWindow song={song} takes={takes} lang={lang} challenge={challenge} />;
}
