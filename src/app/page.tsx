import Link from "next/link";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { CHALLENGES } from "@/content/challenges";
import { checkAll } from "@/lib/constraints";
import { KEY_SPIRITS, spiritById, spiritFor } from "@/content/keys";
import { Flourish } from "@/components/Character";
import { SpiritThumb } from "@/components/SpiritThumb";
import { getDict } from "@/i18n/server";
import { PanelPage } from "@/components/PanelPage";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { lang, t } = await getDict();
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

        <ul className="stagger grid gap-2 lg:grid-cols-2">
          {CHALLENGES.map((c) => {
            const mine = all.filter((s) => s.challengeId === c.id);
            const total = c.constraints(KEY_SPIRITS[0].key, KEY_SPIRITS[0].key).length;
            const best = mine.reduce((acc, s) => {
              const keys = s.data.questKeys ?? [s.data.key];
              const r = checkAll(c.constraints(keys[0], keys[1]), s.data, t);
              return Math.max(acc, r.filter((x) => x.satisfied).length);
            }, 0);
            // Met welke karakters is deze quest al gedaan?
            const withWho = [...new Set(mine.map((s) => spiritFor(s.data.key).id))];
            const done = mine.length > 0 && best === total;

            return (
              <li key={c.id}>
                <Link
                  href={`/challenge/${c.id}`}
                  className={`slot ${done ? "slot-active" : ""} flex h-full items-center gap-3.5 px-3.5 py-3`}
                  
                >
                  <span className="min-w-0 flex-1">
                    <span className="display block text-[16px] leading-tight">
                      {c.text[lang].title}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-[var(--ink-2)]">
                      {c.text[lang].brief}
                    </span>
                  </span>
                  {/* Met wie je hem al gedaan hebt */}
                  {withWho.length > 0 && (
                    <span className="flex shrink-0 -space-x-2">
                      {withWho.slice(0, 4).map((id) => {
                        const sp = spiritById(id);
                        return sp ? <SpiritThumb key={id} spirit={sp} size={36} /> : null;
                      })}
                    </span>
                  )}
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
