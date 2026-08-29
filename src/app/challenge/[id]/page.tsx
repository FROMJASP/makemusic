import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { checkAll } from "@/lib/constraints";
import { SongEditor } from "@/components/SongEditor";
import { Glyph } from "@/components/Glyph";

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
    <div>
      <Link href="/" className="label hover:text-[var(--ink)]">
        ← oefeningen
      </Link>

      <header className="mt-3 flex items-start gap-3.5">
        <span className="tile text-[var(--ink-2)]" style={{ width: 52, height: 52 }}>
          <Glyph name={challenge.icon} size={28} />
        </span>
        <div className="min-w-0">
          <h1 className="display text-[24px] leading-tight">{challenge.title}</h1>
          <p className="mt-0.5 text-[14px] text-[var(--ink-2)]">{challenge.brief}</p>
        </div>
      </header>

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <section className="panel-soft p-4">
          <h2 className="label mb-1.5">Waarom</h2>
          <p className="text-[13.5px] leading-relaxed text-[var(--ink-2)]">{challenge.why}</p>
        </section>
        {challenge.trick && (
          <section
            className="panel-soft p-4"
            style={{
              background: "color-mix(in srgb, var(--sage) 30%, var(--parch-lit))",
              borderColor: "var(--sage-deep)",
            }}
          >
            <h2 className="label mb-1.5" style={{ color: "var(--sage-deep)" }}>
              Onthoud dit
            </h2>
            <p className="text-[13.5px] leading-relaxed text-[var(--ink)]">{challenge.trick}</p>
          </section>
        )}
      </div>

      <hr className="dotted my-6" />

      {/* De lege staat is de werkplek: leg een akkoord neer en het stuk bestaat. */}
      <SongEditor song={null} challenge={challenge} />

      {mine.length > 0 && (
        <section className="mt-8">
          <hr className="dotted mb-5" />
          <h2 className="label mb-2.5">Eerder geschreven</h2>
          <ul className="space-y-2">
            {mine.map((s) => {
              const results = checkAll(challenge.constraints, s.data);
              const done = results.filter((r) => r.satisfied).length;
              const af = done === results.length;
              return (
                <li key={s.id}>
                  <Link
                    href={`/song/${s.id}`}
                    className={`slot ${af ? "slot-active" : ""} flex items-center gap-3 px-3.5 py-2.5`}
                  >
                    <span className="tile" style={{ width: 32, height: 32 }}>
                      <Glyph name="quill" size={17} />
                    </span>
                    <span className="display flex-1 text-[15px]">{s.title}</span>
                    <span
                      className={`text-[12px] font-extrabold ${
                        af ? "text-[var(--sage-deep)]" : "text-[var(--ink-3)]"
                      }`}
                    >
                      {done} / {results.length}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
