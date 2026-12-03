// Meer projecten voor de Projects-lijst, of zoeken op titel (src/lib/projectList.ts).
// GET /api/projects?q=&at=&id=
// POST /api/projects (formulier met title en sampleRate): een nieuw project bij je account, geeft { id }.

import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { getLang } from "@/i18n/server";
import { listProjects } from "@/lib/projectList";
import { projectFromForm } from "@/lib/newProject";
import { db } from "@/db";
import { songs } from "@/db/schema";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "login" }, { status: 401 });
  const u = new URL(req.url).searchParams;
  const at = u.get("at");
  const id = u.get("id");
  return NextResponse.json(await listProjects(user.id, await getLang(), { q: u.get("q") ?? "", after: at && id ? { at, id } : null }));
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "login" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const p = form && projectFromForm(form, await getLang());
  if (!p) return NextResponse.json({ error: "bad form" }, { status: 400 });
  const [row] = await db.insert(songs).values({ userId: user.id, ...p }).returning({ id: songs.id });
  return NextResponse.json({ id: row.id });
}
