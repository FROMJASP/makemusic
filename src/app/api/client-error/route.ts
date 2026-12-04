// Een fout in het scherm (de foutgrens van Next.js, een onafgevangen fout, een
// vastloper uit hangWatch) komt hier terecht. Hij gaat naar de serverlog
// (`docker logs <container> | grep client-error`) en, omdat die log weg is na elke
// deploy, ook naar de tabel `client_errors` (drizzle/0009_client_errors.sql).

import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { currentUser } from "@/lib/auth";

const cut = (v: unknown, n: number) => String(v ?? "").slice(0, n);

/** Soort melding uit het begin van de tekst: SlowCommand, Freeze, Unhandled, of een gewone fout. */
function kindOf(message: string): string {
  const m = /^(SlowCommand|Freeze|Unhandled|Uncaught)\b/.exec(message);
  return m ? m[1] : "error";
}

/** Hooguit 30 meldingen per minuut per adres, zodat niemand de tabel volschrijft. */
const recent = new Map<string, number[]>();
function tooMany(req: Request): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "?";
  const now = Date.now();
  const list = (recent.get(ip) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  recent.set(ip, list);
  if (recent.size > 5000) recent.clear();
  return list.length > 30;
}

export async function POST(req: Request) {
  if (tooMany(req)) return NextResponse.json({ ok: false }, { status: 429 });
  const text = await req.text();
  if (text.length > 20_000) return NextResponse.json({ ok: false }, { status: 413 });
  let b: Record<string, unknown> = {};
  try {
    b = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const user = await currentUser().catch(() => null);
  const row = {
    user: user?.id ?? null,
    url: cut(b.url, 300),
    app: cut(b.app, 40),
    ua: cut(req.headers.get("user-agent"), 200),
    digest: cut(b.digest, 60),
    message: cut(b.message, 1000),
    stack: cut(b.stack, 6000),
  };
  console.error("[client-error]", JSON.stringify(row));
  try {
    await db.execute(sql`INSERT INTO client_errors (user_id, kind, app, url, ua, message, stack, digest)
      VALUES (${row.user}, ${kindOf(row.message)}, ${row.app}, ${row.url}, ${row.ua}, ${row.message}, ${row.stack}, ${row.digest})`);
    if (Math.random() < 0.02) await db.execute(sql`DELETE FROM client_errors WHERE at < now() - interval '60 days'`);
  } catch {
    // Geen tabel (migratie nog niet gedraaid) of geen database: de log hierboven blijft.
  }
  return NextResponse.json({ ok: true });
}
