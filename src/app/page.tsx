import Link from "next/link";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { CHALLENGES } from "@/content/challenges";
import { keyLabel } from "@/lib/theory";
import { checkAll } from "@/lib/constraints";
import { Character, Flourish } from "@/components/Character";
import { getDict } from "@/i18n/server";
import { PanelPage } from "@/components/PanelPage";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { lang, t } = await getDict();
  const all = await db.select().from(songs);

  const counts = new Map<string, { best: number; n: number }>();
  for (const s of all) {
    const c = CHALLENGES.find((x) => x.id === s.challengeId);
    if (!c) continue;
    const done = checkAll(c.constraints, s.data, t).filter((r) => r.satisfied).length;
    const prev = counts.get(c.id) ?? { best: 0, n: 0 };
    counts.set(c.id, { best: Math.max(prev.best, done), n: prev.n + 1 });
  }

  return (
    <PanelPage>
    <div>
      <div className="mb-4 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[27px] leading-none">{t.questsTitle}</h1>
        <Flourish flip />
      </div>

      <p className="mx-auto mb-6 max-w-xl text-center text-[13.5px] text-[var(--ink-2)]">
        {t.questsIntro}
      </p>

      <ul className="stagger grid gap-2 lg:grid-cols-2">
        {CHALLENGES.map((c) => {
          const text = c.text[lang];
          const stat = counts.get(c.id);
          const total = c.constraints.length;
          const done = !!stat && stat.best === total;

          return (
            <li key={c.id}>
              <Link
                href={`/challenge/${c.id}`}
                className={`slot ${done ? "slot-active" : ""} flex items-center gap-3.5 px-3.5 py-3`}
              >
                <span className="tile" style={{ width: 44, height: 44 }}>
                  <Character name={c.character} size={28} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="display block text-[17px] leading-tight">{text.title}</span>
                  <span className="mt-0.5 block text-[13.5px] leading-snug text-[var(--ink-2)]">
                    {text.brief}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-[12px] font-bold text-[var(--ink-3)]">
                    {keyLabel(c.defaultKey, t)}
                  </span>
                  {stat ? (
                    <span
                      className={`text-[12px] font-extrabold ${
                        done ? "text-[var(--sage-deep)]" : "text-[var(--ink-2)]"
                      }`}
                    >
                      {stat.best} / {total}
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
