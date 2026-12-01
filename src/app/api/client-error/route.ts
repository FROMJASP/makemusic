// Een fout in het scherm (de foutgrens van Next.js) komt hier terecht, zodat hij
// in de serverlog staat: `docker logs <container> | grep client-error`. Zonder
// dit zie je in productie alleen "This page couldn't load", zonder oorzaak.

import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";

const cut = (v: unknown, n: number) => String(v ?? "").slice(0, n);

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > 20_000) return NextResponse.json({ ok: false }, { status: 413 });
  let b: Record<string, unknown> = {};
  try {
    b = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const user = await currentUser().catch(() => null);
  console.error(
    "[client-error]",
    JSON.stringify({
      user: user?.id ?? null,
      url: cut(b.url, 300),
      app: cut(b.app, 40),
      ua: cut(req.headers.get("user-agent"), 200),
      digest: cut(b.digest, 60),
      message: cut(b.message, 1000),
      stack: cut(b.stack, 6000),
    }),
  );
  return NextResponse.json({ ok: true });
}
