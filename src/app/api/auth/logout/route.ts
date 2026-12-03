// Uitloggen: de sessie van dit verzoek (cookie of token) is weg.
import { NextResponse } from "next/server";
import { endSession } from "@/lib/auth";

export async function POST() {
  await endSession();
  return NextResponse.json({ ok: true });
}
