import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs, takes as takesTable } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { SongEditor, Companion } from "@/components/SongEditor";
import { getDict } from "@/i18n/server";
import { spiritFor } from "@/content/keys";
import { keyLabel } from "@/lib/theory";
import { idFromKey } from "@/lib/quest";

export const dynamic = "force-dynamic";

export default async function SongPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang, t } = await getDict();
  const [song] = await db.select().from(songs).where(eq(songs.id, id));
  if (!song) notFound();
  const challenge = getChallenge(song.challengeId);
  if (!challenge) notFound();

  const keys = song.data.questKeys ?? [song.data.key];
  const takes = await db
    .select()
    .from(takesTable)
    .where(eq(takesTable.songId, song.id))
    .orderBy(asc(takesTable.createdAt));
  const text = challenge.text[lang];
  const companions: Companion[] = keys.map((k) => {
    const sp = spiritFor(k);
    return {
      id: sp.id,
      name: sp.name[lang],
      epithet: sp.epithet[lang],
      keyLabel: keyLabel(sp.key, t),
      spec: sp.spec,
    };
  });

  return (
    <SongEditor
      song={song}
      challengeId={challenge.id}
      constraints={challenge.constraints(keys[0], keys[1])}
      keys={keys}
      quest={{
        title: text.title,
        brief: text.brief,
        backHref: `/challenge/${challenge.id}?a=${idFromKey(keys[0])}`,
        changeHref: `/challenge/${challenge.id}`,
      }}
      companions={companions}
      earlier={[]}
      takes={takes}
    />
  );
}
