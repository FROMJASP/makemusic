import { notFound } from "next/navigation";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { checkAll } from "@/lib/constraints";
import { SongEditor, Companion } from "@/components/SongEditor";
import { SpiritPicker } from "@/components/SpiritPicker";
import { SpiritThumb } from "@/components/SpiritThumb";
import { getDict } from "@/i18n/server";
import { PanelPage } from "@/components/PanelPage";
import { spiritById } from "@/content/keys";
import { keyLabel } from "@/lib/theory";
import { sameKey } from "@/lib/quest";
import Link from "next/link";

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

  // Zonder metgezel is er nog niets te schrijven: eerst kiezen.
  if (!first || (challenge.keySlots === 2 && !second)) {
    return (
      <PanelPage>
        <div>
          <Link href="/quests" className="label hover:text-[var(--ink)]">
            ← {t.back}
          </Link>
          <header className="mt-3">
            <h1 className="display text-[24px] leading-tight">{text.title}</h1>
            <p className="mt-0.5 text-[14px] text-[var(--ink-2)]">{text.brief}</p>
          </header>
          <hr className="dotted my-5" />

          {!first ? (
            <SpiritPicker slot={0} title={t.chooseCompanion} hint={t.chooseCompanionHint} />
          ) : (
            <>
              <div className="mb-5 flex items-center gap-3">
                <SpiritThumb spirit={first} size={58} />
                <div>
                  <p className="label">{t.companion}</p>
                  <p className="display text-[16px] leading-none">
                    {first.name[lang]} · {keyLabel(first.key, t)}
                  </p>
                </div>
                <Link
                  href={`/challenge/${id}`}
                  className="slot ml-auto px-3 py-1.5 text-[12px] font-bold"
                >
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

  const companions: Companion[] = [first, ...(second ? [second] : [])].map((sp) => ({
    id: sp.id,
    name: sp.name[lang],
    epithet: sp.epithet[lang],
    keyLabel: keyLabel(sp.key, t),
    spec: sp.spec,
  }));

  const earlier = mine.map((s) => {
    const r = checkAll(constraints, s.data, t);
    return {
      id: s.id,
      title: s.title,
      done: r.filter((x) => x.satisfied).length,
      total: r.length,
    };
  });

  return (
    <SongEditor
      song={null}
      challengeId={challenge.id}
      constraints={constraints}
      keys={keys}
      quest={{
        title: text.title,
        brief: text.brief,
        backHref: "/",
        changeHref: `/challenge/${challenge.id}`,
      }}
      companions={companions}
      earlier={earlier}
      takes={[]}
    />
  );
}
