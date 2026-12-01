import { accountOf, currentUser } from "@/lib/auth";
import { getLang } from "@/i18n/server";
import { listProjects } from "@/lib/projectList";
import { Dashboard } from "@/components/studio/Dashboard";

export const dynamic = "force-dynamic";

/**
 * Projects: waar de app opent. Nieuw project en je projecten.
 * Zonder account kan het ook; dan staan je projecten op deze computer en haalt
 * het Dashboard ze daar zelf op. Met account de eerste 50; de rest via
 * /api/projects (meer laden, zoeken).
 */
export default async function DashboardPage() {
  const user = await currentUser();
  const lang = await getLang();
  const list = user ? await listProjects(user.id, lang) : { rows: [], next: null, total: 0 };
  return <Dashboard lang={lang} projects={list.rows} next={list.next} total={list.total} account={user ? await accountOf(user) : null} />;
}
