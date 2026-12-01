// Inloggen in de desktop-app via de browser (zie src/lib/appLogin.ts).
// POST {} begint een koppeling; POST { id } vraagt of hij bevestigd is, en zet
// dan de sessie in het venster van de app.

import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth";
import { startPairing, takePairing } from "@/lib/appLogin";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof body.id !== "string") {
    try {
      return NextResponse.json(startPairing());
    } catch {
      return NextResponse.json({ error: "busy" }, { status: 503 });
    }
  }
  const r = takePairing(body.id);
  if (r.status !== "ok") return NextResponse.json({ status: r.status });
  await startSession(r.userId);
  return NextResponse.json({ status: "ok" });
}
