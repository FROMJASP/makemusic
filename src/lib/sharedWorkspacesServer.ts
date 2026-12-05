// Gedeelde workspaces op de server (docs/workspace-share.md): wie je bent, limieten, en het lezen van een verzoek.
// De regels voor de inhoud staan in workspaceShare.ts (ook in het scherm).

import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedWorkspaceComments, sharedWorkspaceReports, sharedWorkspaces, sharedWorkspaceVotes, users } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import { displayName, MAX_REQUEST_BYTES } from "@/lib/workspaceShare";

/** Limieten per gebruiker. */
export const LIMITS = { total: 20, perDay: 10, commentsPerHour: 30, votesPerHour: 200, reportsPerDay: 20 } as const;

export const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/** Wie er ingelogd is, met de rol (beheer). */
export async function who(): Promise<{ id: string; name: string; admin: boolean } | null> {
  const u = await currentUser();
  if (!u) return null;
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, u.id));
  return { id: u.id, name: u.name, admin: row?.role === "admin" };
}

/**
 * Een JSON-verzoek, of null. Alleen `application/json` (een formulier van een andere site kan dat niet zonder
 * toestemming van de proxy) en hooguit `MAX_REQUEST_BYTES`, ook als de lengte niet in de kop staat.
 */
export async function readJson(req: NextRequest): Promise<unknown> {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_REQUEST_BYTES) return null;
  const text = await req.text().catch(() => "");
  if (!text || text.length > MAX_REQUEST_BYTES) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const since = (ms: number) => new Date(Date.now() - ms);
const count = sql<number>`count(*)`.mapWith(Number);

/** Mag deze gebruiker nog iets delen? Een reden als het niet mag. */
export async function shareBlocked(userId: string): Promise<string | null> {
  const [all] = await db.select({ n: count }).from(sharedWorkspaces).where(and(eq(sharedWorkspaces.userId, userId), eq(sharedWorkspaces.removed, false)));
  if (all.n >= LIMITS.total) return "too many shared workspaces";
  const [day] = await db.select({ n: count }).from(sharedWorkspaces).where(and(eq(sharedWorkspaces.userId, userId), gt(sharedWorkspaces.createdAt, since(86400_000))));
  return day.n >= LIMITS.perDay ? "too many today" : null;
}

export async function commentBlocked(userId: string): Promise<boolean> {
  const [r] = await db.select({ n: count }).from(sharedWorkspaceComments).where(and(eq(sharedWorkspaceComments.userId, userId), gt(sharedWorkspaceComments.createdAt, since(3600_000))));
  return r.n >= LIMITS.commentsPerHour;
}

export async function reportBlocked(userId: string): Promise<boolean> {
  const [r] = await db.select({ n: count }).from(sharedWorkspaceReports).where(and(eq(sharedWorkspaceReports.userId, userId), gt(sharedWorkspaceReports.createdAt, since(86400_000))));
  return r.n >= LIMITS.reportsPerDay;
}

// Stemmen kosten niets en worden niet bewaard als rij per poging; tellen in het geheugen is genoeg tegen een script.
const votes = new Map<string, number[]>();
export function voteBlocked(userId: string): boolean {
  const now = Date.now();
  const list = (votes.get(userId) ?? []).filter((t) => t > now - 3600_000);
  list.push(now);
  votes.set(userId, list);
  if (votes.size > 10_000) for (const [k, v] of votes) if (!v.some((t) => t > now - 3600_000)) votes.delete(k);
  return list.length > LIMITS.votesPerHour;
}

/** Vanaf zoveel meldingen verdwijnt iets uit de galerij tot beheer kijkt (ook in de indexen van drizzle/0010). */
export const HIDE_AT_REPORTS = 3;

/** Wat de galerij per kaart krijgt (geen `data`). */
export const cardFields = {
  id: sharedWorkspaces.id,
  name: sharedWorkspaces.name,
  about: sharedWorkspaces.about,
  looksLike: sharedWorkspaces.looksLike,
  preview: sharedWorkspaces.preview,
  votes: sharedWorkspaces.votes,
  comments: sharedWorkspaces.comments,
  createdAt: sharedWorkspaces.createdAt,
  userId: sharedWorkspaces.userId,
  author: users.name,
};

export async function votedBy(userId: string, ids: string[]): Promise<Set<string>> {
  const v = await db
    .select({ id: sharedWorkspaceVotes.workspaceId })
    .from(sharedWorkspaceVotes)
    .where(and(eq(sharedWorkspaceVotes.userId, userId), inArray(sharedWorkspaceVotes.workspaceId, ids)));
  return new Set(v.map((x) => x.id));
}

type CardRow = { id: string; name: string; about: string; looksLike: string; preview: unknown; votes: number; comments: number; createdAt: Date; userId: string; author: string };
export function card(r: CardRow, voted: Set<string>, me?: string) {
  return {
    id: r.id,
    name: r.name,
    about: r.about,
    looksLike: r.looksLike,
    preview: r.preview,
    votes: r.votes,
    comments: r.comments,
    createdAt: r.createdAt.toISOString(),
    author: displayName(r.author),
    voted: voted.has(r.id),
    mine: r.userId === me,
  };
}

