import { desc, eq, sql } from "drizzle-orm";
import { accountOf, currentUser } from "@/lib/auth";
import { db } from "@/db";
import { songs } from "@/db/schema";
import { getLang } from "@/i18n/server";
import { CHALLENGES, inStudio } from "@/content/challenges";
import { Dashboard } from "@/components/studio/Dashboard";

export const dynamic = "force-dynamic";

/**
 * Het Dashboard: waar de app opent. Nieuw project, recente projecten, challenges.
 * Zonder account kan het ook; dan staan je projecten op deze computer en haalt
 * het Dashboard ze daar zelf op.
 */
export default async function DashboardPage() {
  const user = await currentUser();
  const lang = await getLang();
  const rows = !user ? [] : await db
    .select({
      id: songs.id,
      title: songs.title,
      data: songs.data,
      challengeId: songs.challengeId,
      updatedAt: songs.updatedAt,
      // Met de tabelnamen erbij: anders leest Postgres "id" als takes.id en telt hij altijd nul.
      takes: sql<number>`(select count(*) from takes t where t.song_id = songs.id)`.mapWith(Number),
    })
    .from(songs)
    .where(eq(songs.userId, user.id))
    .orderBy(desc(songs.updatedAt));
  const projects = rows.map((r) => ({
    id: r.id,
    title: r.title,
    key: r.data.key,
    bpm: r.data.bpm ?? 92,
    bars: r.data.sections.reduce((n, x) => n + x.bars.length, 0),
    challenge: CHALLENGES.find((c) => c.id === r.challengeId)?.text[lang].title ?? null,
    takes: r.takes,
    updatedAt: r.updatedAt.toISOString(),
  }));
  const challenges = CHALLENGES.filter(inStudio)
    .sort((a, b) => a.order - b.order)
    .map((c) => ({ id: c.id, keySlots: c.keySlots, majorOnly: !!c.majorOnly, ...c.text[lang] }));
  return <Dashboard lang={lang} projects={projects} challenges={challenges} account={user ? await accountOf(user) : null} />;
}
