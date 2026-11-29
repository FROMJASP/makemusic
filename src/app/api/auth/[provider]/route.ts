// Naar Google of Discord. `?next=` is waar je daarna heen wilt, `?link=1`
// koppelt de provider aan het account waarmee je al ingelogd bent.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { begin, isProvider, OAUTH_COOKIE, origin, safeNext } from "@/lib/oauth";

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) redirect("/login?error=oauth");
  const q = new URL(req.url).searchParams;
  const link = q.get("link") === "1" && !!(await currentUser());
  const base = await origin();
  const go = begin(provider, base, safeNext(q.get("next")), link);
  if (!go) redirect("/login?error=oauth");
  (await cookies()).set(OAUTH_COOKIE, JSON.stringify(go.pending), {
    httpOnly: true,
    secure: base.startsWith("https:"),
    sameSite: "lax",
    path: "/api/auth",
    maxAge: 600,
  });
  redirect(go.url);
}
