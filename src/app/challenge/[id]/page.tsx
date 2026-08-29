import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { createSong } from "@/app/actions";
import { checkAll } from "@/lib/constraints";

export const dynamic = "force-dynamic";

export default async function ChallengePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const challenge = getChallenge(id);
  if (!challenge) notFound();

  const mine = await db
    .select()
    .from(songs)
    .where(eq(songs.challengeId, id))
    .orderBy(desc(songs.updatedAt));

  return (
    <div className="space-y-10">
      <div>
        <Link href="/" className="text-xs text-stone-500 hover:text-stone-300">
          ← alle challenges
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-stone-100">
          {challenge.title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-stone-300">{challenge.brief}</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-stone-800 bg-stone-900/40 p-5">
          <h2 className="text-xs font-medium uppercase tracking-wide text-stone-500">
            Waarom deze opdracht
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-stone-300">{challenge.why}</p>
        </section>
        {challenge.trick && (
          <section className="rounded-lg border border-amber-900/40 bg-amber-950/20 p-5">
            <h2 className="text-xs font-medium uppercase tracking-wide text-amber-600">
              Onthoud dit
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-amber-100/80">{challenge.trick}</p>
          </section>
        )}
      </div>

      <section>
        <h2 className="text-xs font-medium uppercase tracking-wide text-stone-500">
          De beperkingen
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {checkAll(challenge.constraints, { key: challenge.defaultKey, sections: [] }).map(
            (r, i) => (
              <li
                key={i}
                className="rounded-full border border-stone-800 px-3 py-1 text-xs text-stone-400"
              >
                {r.label}
              </li>
            ),
          )}
        </ul>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium uppercase tracking-wide text-stone-500">
            Jouw songs ({mine.length})
          </h2>
          <form action={createSong.bind(null, challenge.id)}>
            <button className="rounded-md bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-900 transition hover:bg-white">
              Nieuwe song
            </button>
          </form>
        </div>

        {mine.length === 0 ? (
          <p className="rounded-lg border border-dashed border-stone-800 p-8 text-center text-sm text-stone-500">
            Nog niets gemaakt. Er is geen goed antwoord — begin gewoon.
          </p>
        ) : (
          <ul className="divide-y divide-stone-800 rounded-lg border border-stone-800">
            {mine.map((s) => {
              const results = checkAll(challenge.constraints, s.data);
              const done = results.filter((r) => r.satisfied).length;
              return (
                <li key={s.id}>
                  <Link
                    href={`/song/${s.id}`}
                    className="flex items-center justify-between px-4 py-3 transition hover:bg-stone-900"
                  >
                    <span className="text-sm text-stone-200">{s.title}</span>
                    <span
                      className={`text-xs tabular-nums ${
                        done === results.length ? "text-emerald-500" : "text-stone-500"
                      }`}
                    >
                      {done}/{results.length}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
