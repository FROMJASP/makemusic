import Link from "next/link";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { CHALLENGES } from "@/content/challenges";
import { keyLabel } from "@/lib/theory";
import { checkAll } from "@/lib/constraints";
import { Glyph, Flourish } from "@/components/Glyph";

export const dynamic = "force-dynamic";

export default async function Home() {
  const all = await db.select().from(songs);
  const byChallenge = new Map<string, typeof all>();
  for (const s of all) {
    const list = byChallenge.get(s.challengeId) ?? [];
    list.push(s);
    byChallenge.set(s.challengeId, list);
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[26px] leading-none">Oefeningen</h1>
        <Flourish flip />
      </div>

      <p className="mx-auto mb-6 max-w-lg text-center text-[14px] text-[var(--ink-2)]">
        Elke oefening geeft je een paar beperkingen en verder niets. Schrijf er zoveel
        stukken onder als je wil, niemand kijkt ze na.
      </p>

      <ul className="space-y-2">
        {CHALLENGES.map((c) => {
          const mine = byChallenge.get(c.id) ?? [];
          const best = mine.reduce((acc, s) => {
            const r = checkAll(c.constraints, s.data);
            return Math.max(acc, r.filter((x) => x.satisfied).length);
          }, 0);
          const total = c.constraints.length;
          const done = mine.length > 0 && best === total;

          return (
            <li key={c.id}>
              <Link
                href={`/challenge/${c.id}`}
                className={`slot ${done ? "slot-active" : ""} flex items-center gap-3.5 px-3.5 py-3`}
              >
                <span className="tile text-[var(--ink-2)]">
                  <Glyph name={c.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="display block text-[17px] leading-tight">{c.title}</span>
                  <span className="mt-0.5 block text-[13.5px] leading-snug text-[var(--ink-2)]">
                    {c.brief}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-[12px] font-bold text-[var(--ink-3)]">
                    {keyLabel(c.defaultKey)}
                  </span>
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
  );
}

function Star() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="text-[var(--gold)]">
      <path
        d="M7 1.5 8.4 5.3 12.3 5.6 9.4 8.2l1 3.8L7 9.9 3.6 12l1-3.8L1.7 5.6l3.9-.3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}
