import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { SongEditor } from "@/components/SongEditor";
import { getDict } from "@/i18n/server";
import { Character } from "@/components/Character";
import { PanelPage } from "@/components/PanelPage";

export const dynamic = "force-dynamic";

export default async function SongPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getDict();
  const [song] = await db.select().from(songs).where(eq(songs.id, id));
  if (!song) notFound();
  const challenge = getChallenge(song.challengeId);
  if (!challenge) notFound();

  return (
    <PanelPage>
    <div>
      <Link
        href={`/challenge/${challenge.id}`}
        className="label flex items-center gap-2 hover:text-[var(--ink)]"
      >
        <Character name={challenge.character} size={18} />
        {challenge.text[lang].title}
      </Link>
      <div className="mt-4">
        <SongEditor song={song} challenge={challenge} />
      </div>
    </div>
    </PanelPage>
  );
}
