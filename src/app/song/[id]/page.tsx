import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { SongEditor } from "@/components/SongEditor";

export const dynamic = "force-dynamic";

export default async function SongPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [song] = await db.select().from(songs).where(eq(songs.id, id));
  if (!song) notFound();
  const challenge = getChallenge(song.challengeId);
  if (!challenge) notFound();

  return (
    <div className="space-y-6">
      <Link
        href={`/challenge/${challenge.id}`}
        className="block text-xs text-stone-500 hover:text-stone-300"
      >
        ← {challenge.title}
      </Link>
      <SongEditor song={song} challenge={challenge} />
    </div>
  );
}
