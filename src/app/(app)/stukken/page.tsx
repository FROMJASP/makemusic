import Link from "next/link";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { desc } from "drizzle-orm";
import { getChallenge } from "@/content/challenges";
import { checkAll } from "@/lib/constraints";
import { keyLabel } from "@/lib/theory";
import { spiritFor } from "@/content/keys";
import { Flourish } from "@/components/Character";
import { SpiritThumb } from "@/components/SpiritThumb";
import { getDict } from "@/i18n/server";
import { PanelPage } from "@/components/PanelPage";

export const dynamic = "force-dynamic";

export default async function StukkenPage() {
  const { lang, t } = await getDict();
  const all = await db.select().from(songs).orderBy(desc(songs.updatedAt));

  return (
    <PanelPage>
    <div>
      <div className="mb-5 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[27px] leading-none">{t.piecesTitle}</h1>
        <Flourish flip />
      </div>

      {all.length === 0 ? (
        <p className="panel-soft mx-auto max-w-md p-6 text-center text-[14px] text-[var(--ink-2)]">
          {t.piecesEmpty}
        </p>
      ) : (
        <ul className="stagger grid gap-2 lg:grid-cols-2">
          {all.map((s) => {
            const challenge = getChallenge(s.challengeId);
            const keys = s.data.questKeys ?? [s.data.key];
            const results = challenge
              ? checkAll(challenge.constraints(keys[0], keys[1]), s.data, t)
              : [];
            const done = results.filter((r) => r.satisfied).length;
            const af = results.length > 0 && done === results.length;
            return (
              <li key={s.id} className="flex items-stretch gap-1.5">
                <Link
                  href={`/song/${s.id}`}
                  className={`slot ${af ? "slot-active" : ""} flex flex-1 items-center gap-3.5 px-3.5 py-3`}
                >
                  <span className="tile" style={{ width: 40, height: 40 }}>
                    <SpiritThumb spirit={spiritFor(s.data.key)} size={36} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="display block text-[16px] leading-tight">{s.title}</span>
                    <span className="mt-0.5 block text-[13px] text-[var(--ink-2)]">
                      {challenge ? challenge.text[lang].title : t.loosePiece} ·{" "}
                      {keyLabel(s.data.key, t)}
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
                {/* De nieuwe studio, naast de oude werkplek tot alles is overgezet. */}
                <Link href={`/studio/${s.id}`} className="slot flex items-center px-3 text-[12.5px] font-extrabold">
                  Studio
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
    </PanelPage>
  );
}
