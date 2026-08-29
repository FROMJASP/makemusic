import Link from "next/link";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { desc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { checkAll } from "@/lib/constraints";
import { keyLabel } from "@/lib/theory";
import { Glyph, Flourish } from "@/components/Glyph";

export const dynamic = "force-dynamic";

export default async function StukkenPage() {
  const all = await db.select().from(songs).orderBy(desc(songs.updatedAt));

  return (
    <div>
      <div className="mb-5 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[26px] leading-none">Mijn stukken</h1>
        <Flourish flip />
      </div>

      {all.length === 0 ? (
        <p className="panel-soft p-6 text-center text-[14px] text-[var(--ink-2)]">
          Nog niets geschreven. Kies een oefening en leg je eerste akkoord neer.
        </p>
      ) : (
        <ul className="space-y-2">
          {all.map((s) => {
            const challenge = getChallenge(s.challengeId);
            const results = challenge ? checkAll(challenge.constraints, s.data) : [];
            const done = results.filter((r) => r.satisfied).length;
            const af = results.length > 0 && done === results.length;
            return (
              <li key={s.id}>
                <Link
                  href={`/song/${s.id}`}
                  className={`slot ${af ? "slot-active" : ""} flex items-center gap-3.5 px-3.5 py-3`}
                >
                  <span className="tile text-[var(--ink-2)]">
                    <Glyph name={challenge?.icon ?? "quill"} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="display block text-[16px] leading-tight">{s.title}</span>
                    <span className="mt-0.5 block text-[13px] text-[var(--ink-2)]">
                      {challenge?.title ?? "losse schets"} · {keyLabel(s.data.key)}
                    </span>
                  </span>
                  {results.length > 0 && (
                    <span
                      className={`shrink-0 text-[12px] font-extrabold ${
                        af ? "text-[var(--sage-deep)]" : "text-[var(--ink-3)]"
                      }`}
                    >
                      {done} / {results.length}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
