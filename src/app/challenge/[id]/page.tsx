import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { checkAll } from "@/lib/constraints";
import { SongEditor } from "@/components/SongEditor";
import { KeyShapes } from "@/components/KeyShapes";
import { SpiritBadge } from "@/components/SpiritBadge";
import { SpiritPicker } from "@/components/SpiritPicker";
import { SpiritPortrait } from "@/components/SpiritPortrait";
import { Character } from "@/components/Character";
import { getDict } from "@/i18n/server";
import { PanelPage } from "@/components/PanelPage";
import { spiritById } from "@/content/keys";
import { keyLabel } from "@/lib/theory";
import { sameKey } from "@/lib/quest";

export const dynamic = "force-dynamic";

export default async function ChallengePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ a?: string; b?: string }>;
}) {
  const { id } = await params;
  const { a, b } = await searchParams;
  const { lang, t } = await getDict();
  const challenge = getChallenge(id);
  if (!challenge) notFound();

  const text = challenge.text[lang];
  const first = a ? spiritById(a) : undefined;
  const second = b ? spiritById(b) : undefined;

  const header = (
    <>
      <Link href="/" className="label hover:text-[var(--ink)]">
        ← {t.back}
      </Link>
      <header className="mt-3">
        <h1 className="display text-[24px] leading-tight">{text.title}</h1>
        <p className="mt-0.5 text-[14px] text-[var(--ink-2)]">{text.brief}</p>
      </header>
    </>
  );

  // Zonder metgezel is er nog niets te schrijven: eerst kiezen.
  if (!first || (challenge.keySlots === 2 && !second)) {
    return (
      <PanelPage>
        <div>
          {header}
          <hr className="dotted my-5" />
          {!first ? (
            <SpiritPicker slot={0} title={t.chooseCompanion} hint={t.chooseCompanionHint} />
          ) : (
            <>
              <div className="mb-5 flex items-center gap-3">
                <SpiritPortrait spec={first.spec} size={46} />
                <div>
                  <p className="label">{t.companion}</p>
                  <p className="display text-[16px] leading-none">
                    {first.name[lang]} · {keyLabel(first.key, t)}
                  </p>
                </div>
                <Link href={`/challenge/${id}`} className="slot ml-auto px-3 py-1.5 text-[12px] font-bold">
                  {t.change}
                </Link>
              </div>
              <SpiritPicker slot={1} taken={first.id} title={t.chooseSecond} hint={t.chooseSecondHint} />
            </>
          )}
        </div>
      </PanelPage>
    );
  }

  const keys = second ? [first.key, second.key] : [first.key];
  const constraints = challenge.constraints(keys[0], keys[1]);

  const mine = (
    await db.select().from(songs).where(eq(songs.challengeId, id)).orderBy(desc(songs.updatedAt))
  ).filter((s) => sameKey(s.data.key, keys[0]));

  return (
    <PanelPage>
      <div>
        {header}

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <SpiritBadge songKey={first.key} motion={challenge.motion} />
          {second && <SpiritBadge songKey={second.key} motion={challenge.motion} />}
        </div>
        <div className="mt-2 flex items-center gap-3 text-[12px] text-[var(--ink-3)]">
          <span>
            {t.withCompanion(first.name[lang])}
            {second ? ` ${t.andThen(second.name[lang])}` : ""}
          </span>
          <Link href={`/challenge/${id}`} className="slot px-2.5 py-1 font-bold">
            {t.pickAnother}
          </Link>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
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

        <div className="mt-3">
          <KeyShapes songKey={keys[0]} />
        </div>

        <hr className="dotted my-6" />

        <SongEditor song={null} challengeId={challenge.id} constraints={constraints} keys={keys} />

        {mine.length > 0 && (
          <section className="mt-8">
            <hr className="dotted mb-5" />
            <h2 className="label mb-2.5">{t.earlier}</h2>
            <ul className="space-y-2">
              {mine.map((s) => {
                const results = checkAll(constraints, s.data, t);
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
