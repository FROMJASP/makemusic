import Link from "next/link";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { CHALLENGES } from "@/content/challenges";
import { keyLabel } from "@/lib/theory";

export const dynamic = "force-dynamic";

export default async function Home() {
  const all = await db.select().from(songs);
  const counts = new Map<string, number>();
  for (const s of all) counts.set(s.challengeId, (counts.get(s.challengeId) ?? 0) + 1);

  return (
    <div className="space-y-10">
      <div className="max-w-2xl space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-100">Challenges</h1>
        <p className="text-sm leading-relaxed text-stone-400">
          Elke challenge is een set beperkingen. Je kunt er zoveel liedjes onder maken als je
          wil, niets wordt beoordeeld. De beperkingen duwen je in materiaal dat je anders
          overslaat, en dat is waar je van leert.
        </p>
      </div>

      <ol className="space-y-3">
        {CHALLENGES.map((c) => {
          const n = counts.get(c.id) ?? 0;
          return (
            <li key={c.id}>
              <Link
                href={`/challenge/${c.id}`}
                className="group flex items-start gap-4 rounded-lg border border-stone-800 bg-stone-900/40 p-4 transition hover:border-stone-700 hover:bg-stone-900"
              >
                <span className="mt-0.5 w-6 shrink-0 text-sm tabular-nums text-stone-600">
                  {c.order}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-stone-100">{c.title}</span>
                  <span className="mt-1 block text-sm text-stone-400">{c.brief}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-xs text-stone-500">{keyLabel(c.defaultKey)}</span>
                  {n > 0 && (
                    <span className="mt-1 block text-xs text-emerald-500">
                      {n} {n === 1 ? "song" : "songs"}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
