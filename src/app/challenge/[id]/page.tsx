import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { checkAll } from "@/lib/constraints";
import { SongEditor } from "@/components/SongEditor";
import { KeyShapes } from "@/components/KeyShapes";
import { Character } from "@/components/Character";
import { SpiritBadge } from "@/components/SpiritBadge";
import { getDict } from "@/i18n/server";
import { PanelPage } from "@/components/PanelPage";

export const dynamic = "force-dynamic";

export default async function ChallengePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang, t } = await getDict();
  const challenge = getChallenge(id);
  if (!challenge) notFound();

  const text = challenge.text[lang];
  const mine = await db
    .select()
    .from(songs)
    .where(eq(songs.challengeId, id))
    .orderBy(desc(songs.updatedAt));

  return (
    <PanelPage>
    <div>
      <Link href="/" className="label hover:text-[var(--ink)]">
        ← {t.back}
      </Link>

      <header className="mt-3 flex items-start gap-3.5">
        <span className="tile" style={{ width: 56, height: 56 }}>
          <Character name={challenge.character} size={36} />
        </span>
        <div className="min-w-0">
          <h1 className="display text-[24px] leading-tight">{text.title}</h1>
          <p className="mt-0.5 text-[14px] text-[var(--ink-2)]">{text.brief}</p>
        </div>
      </header>

      <div className="mt-4">
        <SpiritBadge songKey={challenge.defaultKey} />
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <section className="panel-soft p-4">
          <h2 className="label mb-1.5">{t.why}</h2>
          <p className="text-[13.5px] leading-relaxed text-[var(--ink-2)]">{text.why}</p>
        </section>
        {text.trick && (
          <section
            className="panel-soft p-4"
            style={{
              background: "color-mix(in srgb, var(--sage) 30%, var(--parch-lit))",
              borderColor: "var(--sage-deep)",
            }}
          >
            <h2 className="label mb-1.5" style={{ color: "var(--sage-deep)" }}>
              {t.remember}
            </h2>
            <p className="text-[13.5px] leading-relaxed text-[var(--ink)]">{text.trick}</p>
          </section>
        )}
      </div>

      {/* Naslagwerk bij de toonsoort van deze quest. */}
      <div className="mt-3">
        <KeyShapes songKey={challenge.defaultKey} />
      </div>

      <hr className="dotted my-6" />

      {/* De lege staat is de werkplek: leg een akkoord neer en het stuk bestaat. */}
      <SongEditor song={null} challenge={challenge} />

      {mine.length > 0 && (
        <section className="mt-8">
          <hr className="dotted mb-5" />
          <h2 className="label mb-2.5">{t.earlier}</h2>
          <ul className="space-y-2">
            {mine.map((s) => {
              const results = checkAll(challenge.constraints, s.data, t);
              const done = results.filter((r) => r.satisfied).length;
              const af = done === results.length;
              return (
                <li key={s.id}>
                  <Link
                    href={`/song/${s.id}`}
                    className={`slot ${af ? "slot-active" : ""} flex items-center gap-3 px-3.5 py-2.5`}
                  >
                    <span className="tile" style={{ width: 34, height: 34 }}>
                      <Character name="quill" size={20} />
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
    </PanelPage>
  );
}
