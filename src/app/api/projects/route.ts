// Meer projecten voor de Projects-lijst, of zoeken op titel (src/lib/projectList.ts).
// GET /api/projects?q=&at=&id=

import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { getLang } from "@/i18n/server";
import { listProjects } from "@/lib/projectList";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "login" }, { status: 401 });
  const u = new URL(req.url).searchParams;
  const at = u.get("at");
  const id = u.get("id");
  return NextResponse.json(await listProjects(user.id, await getLang(), { q: u.get("q") ?? "", after: at && id ? { at, id } : null }));
}
