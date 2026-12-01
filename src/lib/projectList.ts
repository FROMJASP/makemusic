// De Projects-lijst van een account, 50 tegelijk en nieuwste eerst (1-12-2026).
// Alleen wat de lijst toont: niet de hele inhoud van elk project, want iemand kan
// duizenden projecten hebben met elk honderden takes. Gebruikt door de pagina
// (eerste 50) en /api/projects (meer laden en zoeken).

import "server-only";
import { and, desc, eq, ilike, or, sql, lt } from "drizzle-orm";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { CHALLENGES } from "@/content/challenges";
import type { Lang } from "@/i18n/dict";
import type { Key } from "@/lib/theory";
import type { ProjectRow } from "@/components/studio/Dashboard";

export const PAGE = 50;

/** Waar de vorige bladzijde ophield: het laatste project (tijd en id). */
export interface Cursor {
  at: string;
  id: string;
}

export async function listProjects(userId: string, lang: Lang, opts: { q?: string; after?: Cursor | null } = {}): Promise<{ rows: ProjectRow[]; next: Cursor | null; total: number }> {
  const q = (opts.q ?? "").trim().slice(0, 120);
  const after = opts.after && !Number.isNaN(Date.parse(opts.after.at)) && /^[0-9a-f-]{36}$/i.test(opts.after.id) ? opts.after : null;
  const at = after ? new Date(after.at) : null;
  const rows = await db
    .select({
      id: songs.id,
      title: songs.title,
      key: sql<Key>`${songs.data}->'key'`,
      bpm: sql<number | null>`(${songs.data}->>'bpm')::float8`,
      bars: sql<number>`(select coalesce(sum(jsonb_array_length(s->'bars')), 0) from jsonb_array_elements(coalesce(${songs.data}->'sections', '[]'::jsonb)) s)`.mapWith(Number),
      challengeId: songs.challengeId,
      updatedAt: songs.updatedAt,
      // Met de tabelnamen erbij: anders leest Postgres "id" als takes.id en telt hij altijd nul.
      takes: sql<number>`(select count(*) from takes t where t.song_id = songs.id)`.mapWith(Number),
    })
    .from(songs)
    .where(
      and(
        eq(songs.userId, userId),
        q ? ilike(songs.title, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined,
        at && after ? or(lt(songs.updatedAt, at), and(eq(songs.updatedAt, at), lt(songs.id, after.id))) : undefined,
      ),
    )
    .orderBy(desc(songs.updatedAt), desc(songs.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  // Het totaal voor de statusbalk; met de index op user_id is dat goedkoop.
  const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(songs).where(eq(songs.userId, userId));
  const last = page[page.length - 1];
  return {
    rows: page.map((r) => ({
      id: r.id,
      title: r.title,
      key: r.key ?? { tonic: "C", mode: "major" },
      bpm: r.bpm ?? 92,
      bars: r.bars,
      challenge: CHALLENGES.find((c) => c.id === r.challengeId)?.text[lang].title ?? null,
      takes: r.takes,
      updatedAt: r.updatedAt.toISOString(),
    })),
    next: rows.length > PAGE && last ? { at: last.updatedAt.toISOString(), id: last.id } : null,
    total: n,
  };
}
