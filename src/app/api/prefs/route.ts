import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import { cleanLayout } from "@/lib/layout";
import { cleanSync, mergeWorkspaces } from "@/lib/workspaceClean";
import { cleanTemplateSync, mergeTemplates } from "@/lib/templateClean";
import { cleanPresetSync, mergePresets } from "@/lib/presetClean";
import { cleanCollSync, mergeColl } from "@/lib/collectionClean";
import { cleanThemeSync, mergeThemes } from "@/lib/themeClean";

export const runtime = "nodejs";

/** De voorkeuren van wie ingelogd is: de indeling van de studio, de eigen workspaces, templates en effectpresets. */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const [row] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, user.id));
  return NextResponse.json({ layout: row?.prefs?.layout ?? null, workspaces: row?.prefs?.workspaces ?? null, templates: row?.prefs?.templates ?? null, presets: row?.prefs?.presets ?? null, collections: row?.prefs?.collections ?? null, themes: row?.prefs?.themes ?? null });
}

export async function PUT(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { layout?: unknown; workspaces?: unknown; templates?: unknown; presets?: unknown; collections?: unknown; themes?: unknown } | null;
  if (!body?.layout && !body?.workspaces && !body?.templates && !body?.presets && !body?.collections && !body?.themes) return NextResponse.json({ error: "bad body" }, { status: 400 });
  // Alleen wat klopt komt erin. Workspaces worden samengevoegd met wat er al staat,
  // zodat twee computers die tegelijk iets bewaren niets van elkaar weggooien.
  const out = await db.transaction(async (tx) => {
    const [row] = await tx.select({ prefs: users.prefs }).from(users).where(eq(users.id, user.id)).for("update");
    const prefs = { ...(row?.prefs ?? {}) };
    if (body.layout) prefs.layout = cleanLayout(body.layout);
    if (body.workspaces) prefs.workspaces = mergeWorkspaces(cleanSync(prefs.workspaces), cleanSync(body.workspaces));
    if (body.templates) prefs.templates = mergeTemplates(cleanTemplateSync(prefs.templates), cleanTemplateSync(body.templates));
    if (body.presets) prefs.presets = mergePresets(cleanPresetSync(prefs.presets), cleanPresetSync(body.presets));
    if (body.collections) prefs.collections = mergeColl(cleanCollSync(prefs.collections), cleanCollSync(body.collections));
    if (body.themes) prefs.themes = mergeThemes(cleanThemeSync(prefs.themes), cleanThemeSync(body.themes));
    await tx.update(users).set({ prefs }).where(eq(users.id, user.id));
    return prefs;
  });
  return NextResponse.json({ ok: true, workspaces: out.workspaces ?? null, templates: out.templates ?? null, presets: out.presets ?? null, collections: out.collections ?? null, themes: out.themes ?? null });
}
