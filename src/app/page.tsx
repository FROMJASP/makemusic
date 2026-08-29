import Link from "next/link";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { CHALLENGES } from "@/content/challenges";
import { keyLabel } from "@/lib/theory";
import { checkAll } from "@/lib/constraints";
import { KEY_SPIRITS, spiritById } from "@/content/keys";
import { Flourish } from "@/components/Character";
import { SpiritPortrait } from "@/components/SpiritPortrait";
import { getDict } from "@/i18n/server";
import { PanelPage } from "@/components/PanelPage";
import { sameKey } from "@/lib/quest";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ with?: string }>;
}) {
  const { with: withId } = await searchParams;
  const { lang, t } = await getDict();

  const spirit = (withId ? spiritById(withId) : undefined) ?? KEY_SPIRITS[0];
  const all = await db.select().from(songs);

  return (
    <PanelPage>
      <div>
        <div className="mb-4 flex items-center justify-center gap-3">
          <Flourish />
          <h1 className="display text-[27px] leading-none">{t.questsTitle}</h1>
          <Flourish flip />
        </div>

        <p className="mx-auto mb-5 max-w-xl text-center text-[13.5px] text-[var(--ink-2)]">
          {t.questsIntro}
        </p>

        {/* Kies eerst met wie je speelt; de quests werken in elke toonsoort. */}
        <section className="panel-soft mb-6 p-3">
          <h2 className="label mb-2">{t.yourCompanion}</h2>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {KEY_SPIRITS.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/?with=${s.id}`}
                  scroll={false}
                  className={`slot ${
                    s.id === spirit.id ? "slot-active" : ""
                  } flex w-[76px] flex-col items-center gap-0.5 px-1 py-1.5`}
                >
                  <SpiritPortrait spec={s.spec} size={44} />
                  <span className="display text-[12px] leading-none">{s.name[lang]}</span>
                  <span className="text-[9.5px] font-bold leading-none text-[var(--ink-3)]">
                    {s.key.tonic}
                    {s.key.mode === "minor" ? "m" : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="mb-2.5 flex items-center gap-3">
          <SpiritPortrait spec={spirit.spec} size={40} />
          <div>
            <h2 className="display text-[17px] leading-none">
              {t.questsWith(spirit.name[lang])}
            </h2>
            <p className="mt-0.5 text-[11.5px] font-bold uppercase tracking-[0.1em] text-[var(--ink-3)]">
              {keyLabel(spirit.key, t)} · {spirit.epithet[lang]}
            </p>
          </div>
          <span
            className="ml-auto h-[3px] flex-1 rounded-full"
            style={{ background: spirit.spec.colors[1], opacity: 0.45 }}
          />
        </div>

        <ul className="stagger grid gap-2 lg:grid-cols-2">
          {CHALLENGES.map((c) => {
            const constraints = c.constraints(spirit.key, spirit.key);
            const mine = all.filter(
              (s) => s.challengeId === c.id && sameKey(s.data.key, spirit.key),
            );
            const best = mine.reduce((acc, s) => {
              const r = checkAll(
                c.constraints(spirit.key, (s.data.questKeys ?? [])[1] ?? spirit.key),
                s.data,
                t,
              );
              return Math.max(acc, r.filter((x) => x.satisfied).length);
            }, 0);
            const total = constraints.length;
            const done = mine.length > 0 && best === total;

            return (
              <li key={c.id}>
                <Link
                  href={`/challenge/${c.id}?a=${spirit.id}`}
                  className={`slot ${done ? "slot-active" : ""} flex h-full items-center gap-3.5 px-3.5 py-3`}
                  style={done ? undefined : { borderLeft: `4px solid ${spirit.spec.colors[1]}` }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="display block text-[16px] leading-tight">
                      {c.text[lang].title}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-[var(--ink-2)]">
                      {c.text[lang].brief}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {c.keySlots === 2 && (
                      <span className="rounded-full bg-[var(--parch-deep)] px-2 py-0.5 text-[9.5px] font-extrabold text-[var(--ink-2)]">
                        2
                      </span>
                    )}
                    {mine.length > 0 ? (
                      <span
                        className={`text-[12px] font-extrabold ${
                          done ? "text-[var(--sage-deep)]" : "text-[var(--ink-2)]"
                        }`}
                      >
                        {best} / {total}
                      </span>
                    ) : (
                      <Star />
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </PanelPage>
  );
}

function Star() {
  return (
    <svg width="15" height="15" viewBox="0 0 14 14" aria-hidden>
      <path
        d="M7 1.5 8.4 5.3 12.3 5.6 9.4 8.2l1 3.8L7 9.9 3.6 12l1-3.8L1.7 5.6l3.9-.3Z"
        fill="var(--gold)"
        stroke="var(--ink)"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}
