import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { SongEditor } from "@/components/SongEditor";
import { getDict } from "@/i18n/server";
import { SpiritPortrait } from "@/components/SpiritPortrait";
import { PanelPage } from "@/components/PanelPage";

export const dynamic = "force-dynamic";

export default async function SongPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getDict();
  const [song] = await db.select().from(songs).where(eq(songs.id, id));
  if (!song) notFound();
  const challenge = getChallenge(song.challengeId);
  if (!challenge) notFound();
  const keys = song.data.questKeys ?? [song.data.key];

  return (
    <PanelPage>
    <div>
      <Link
        href={`/challenge/${challenge.id}`}
        className="label flex items-center gap-2 hover:text-[var(--ink)]"
      >
        {challenge.text[lang].title}
      </Link>
      <div className="mt-4">
        <SongEditor
          song={song}
          challengeId={challenge.id}
          constraints={challenge.constraints(keys[0], keys[1])}
          keys={keys}
        />
      </div>
    </div>
    </PanelPage>
  );
}
