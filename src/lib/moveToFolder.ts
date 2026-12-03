"use client";

// Een oud project (in de browseropslag of in je account) naar een map op schijf
// zetten (docs/projectmappen.md, stap 4). Het geluid komt uit de browseropslag
// van deze computer; wat hier niet staat, staat daarna als "missing" in het
// project. Het oude project blijft staan: niets wordt weggegooid.

import type { Song, Take } from "@/db/schema";
import { FolderProject } from "@/lib/folderProject";
import { localProject, localTakes } from "@/lib/projectStore";
import { PROJECT_FORMAT, projectFiles, type ProjectFile } from "@/lib/projectFiles";
import { rememberRecent } from "@/lib/recentProjects";
import { getTake } from "@/lib/takeStore";
import { api } from "@/lib/api";

const MOVED = "ohmydaw-moved";

/** Welke oude projecten al in een map staan: oud id naar projectbestand. */
export function movedProjects(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(MOVED) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function markMoved(id: string, file: string) {
  try {
    localStorage.setItem(MOVED, JSON.stringify({ ...movedProjects(), [id]: file }));
  } catch {}
}

async function load(id: string, local: boolean): Promise<{ song: Pick<Song, "id" | "title" | "challengeId" | "data" | "createdAt" | "updatedAt">; takes: Take[] } | null> {
  if (local) {
    const song = await localProject(id);
    return song ? { song, takes: await localTakes(id) } : null;
  }
  const res = await api(`/api/songs/${id}`);
  if (!res.ok) return null;
  const song = await res.json();
  const takes = (await api(`/api/takes?songId=${id}`).then((r) => (r.ok ? r.json() : []))) as Take[];
  return { song, takes };
}

/** Het geluid van een oude take: eerst deze computer, dan (heel oude opnames) de server. */
async function audioOf(t: Take): Promise<Blob | null> {
  const here = await getTake(t.id);
  if (here) return here;
  if (t.storage === "server" && t.file) {
    const res = await api(`/api/takes/${t.id}`).catch(() => null);
    if (res?.ok) return new Blob([await res.arrayBuffer()], { type: t.mime || "audio/webm" });
  }
  return null;
}

export interface Moved {
  file: string;
  title: string;
  takes: number;
  /** Takes waarvan het geluid niet op deze computer stond. */
  missing: number;
}

export async function moveToFolder(id: string, local: boolean, where: string, onTake?: (done: number, total: number) => void): Promise<Moved | null> {
  const old = await load(id, local);
  if (!old) return null;
  const { song, takes } = old;
  const iso = (d: Date | string) => new Date(d).toISOString();
  const pf: ProjectFile = {
    format: PROJECT_FORMAT,
    // Hetzelfde id: regions en comps verwijzen naar take-id's, die blijven ook gelijk.
    id: song.id,
    title: song.title,
    challengeId: song.challengeId,
    data: song.data,
    takes: takes.map((t) => ({ ...t, storage: "folder", file: "", createdAt: iso(t.createdAt) })),
    createdAt: iso(song.createdAt),
    updatedAt: iso(song.updatedAt),
  };
  const created = await projectFiles.create(where, song.title, pf);
  const fp = await FolderProject.open(created.file);
  let missing = 0;
  let done = 0;
  for (const t of fp.takes()) {
    const blob = await audioOf(takes.find((x) => x.id === t.id) ?? t);
    if (blob) await fp.backend.putAudio(t, blob);
    else missing++;
    onTake?.(++done, takes.length);
  }
  markMoved(id, created.file);
  rememberRecent(created.file, song.title);
  return { file: created.file, title: song.title, takes: takes.length, missing };
}
