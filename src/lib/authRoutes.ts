// Gedeeld door de API-routes voor inloggen (src/app/api/auth/*). Vroeger waren
// dit server actions; een statische studio in de app (vanaf 0.32.0) kan geen
// server actions aanroepen, dus nu gewone routes voor browser en app samen.

import "server-only";
import { NextResponse } from "next/server";
import { createSessionToken, startSession } from "@/lib/auth";

export type AuthError = "invalid" | "exists" | "short" | "email" | "busy" | "expired";

/** De body als object, ook als hij leeg of kapot is. */
export async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => null);
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
}

export const str = (v: unknown) => (typeof v === "string" ? v : "");

export const fail = (error: AuthError, status = 400) => NextResponse.json({ error }, { status });

/**
 * Ingelogd: de browser krijgt de cookie, de app (die `token: true` vraagt) het
 * token zelf, dat hij als Authorization-header meestuurt.
 */
export async function signedIn(userId: string, wantToken: boolean) {
  if (wantToken) {
    const { token } = await createSessionToken(userId);
    return NextResponse.json({ ok: true, token });
  }
  await startSession(userId);
  return NextResponse.json({ ok: true });
}
