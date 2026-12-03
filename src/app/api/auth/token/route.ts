// Voor de verhuizing van een oude app naar het eigen scherm (src/app/carry): de
// pagina op ohmydaw.com is nog ingelogd met de cookie en vraagt hier een token
// voor het nieuwe scherm, zodat je niet opnieuw hoeft in te loggen. Alleen met
// de cookie (dus vanaf onze eigen site), nooit met een token.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSessionToken, currentUser, SESSION_COOKIE } from "@/lib/auth";

export async function POST(req: Request) {
  if (req.headers.get("authorization") || !(await cookies()).get(SESSION_COOKIE)) return NextResponse.json({ token: null });
  const user = await currentUser();
  if (!user) return NextResponse.json({ token: null });
  const { token } = await createSessionToken(user.id);
  return NextResponse.json({ token });
}
