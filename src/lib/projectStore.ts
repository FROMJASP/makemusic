"use client";

// Waar een project bewaard wordt. Met een account op de server (alleen de
// gegevens, nooit het geluid); zonder account alles op deze computer, in
// dezelfde browseropslag als de opnames. Het Edit-venster praat alleen met deze
// laag en weet verder niet waar het project staat.

import type { Song, Take } from "@/db/schema";
import type { SongData } from "@/lib/song";
import { putTake, removeTake, runIn } from "@/lib/takeStore";
import { api } from "@/lib/api";

/** Wat een nieuwe opname of een geïmporteerd bestand bij zich heeft. */
export interface TakeMeta {
  songId: string;
  trackId: string;
  name: string;
  durationMs: number;
  startBar: number;
  barCount: number;
  bpm: number;
  lap: number;
  mime: string;
  offsetMs: number;
}

export interface ProjectBackend {
  /** True als het project alleen op deze computer staat. */
  local: boolean;
  save(id: string, challengeId: string, title: string, data: SongData): Promise<void>;
  listTakes(songId: string): Promise<Take[]>;
  /** De gegevens van een opname vastleggen; het geluid zet de studio zelf in de opslag. */
  addTake(meta: TakeMeta): Promise<Take | null>;
  deleteTake(id: string): Promise<void>;
  /** Het geluid van een take bewaren (browseropslag, of als bestand in de projectmap). */
  putAudio(take: Take, blob: Blob): Promise<void>;
  /** Het geluid weghalen. Een projectmap laat het bestand staan, zoals Pro Tools. */
  removeAudio(take: Take): Promise<void>;
  /** Opruimen: het geluid echt weggooien, ook uit een projectmap. Geeft de vrijgekomen bytes (0 als onbekend). */
  purgeAudio(take: Take): Promise<number>;
  /** Alleen een projectmap: de motor schrijft de take zelf in de map, zonder dat het geluid door het scherm gaat. */
  nativeTake?(take: Take, rec: { path: string; channels: number[]; from: number; to: number }): Promise<boolean>;
  /** Alleen een projectmap: de map in Finder of Verkenner tonen. */
  reveal?(): Promise<void>;
  /** Alleen een projectmap: een export in `Bounces` zetten en die map tonen. Geeft de naam binnen het project. */
  saveBounce?(file: Blob, name: string): Promise<string>;
}

const browserAudio = {
  putAudio: (take: Take, blob: Blob) => putTake(take.id, blob).then(() => undefined),
  removeAudio: (take: Take) => removeTake(take.id).then(() => undefined),
  purgeAudio: (take: Take) => removeTake(take.id).then(() => 0),
};

export const serverBackend: ProjectBackend = {
  local: false,
  ...browserAudio,
  async save(id, _challengeId, title, data) {
    const res = await api(`/api/songs/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, data }),
    });
    if (!res.ok) throw new Error(`opslaan: ${res.status}`);
  },
  async listTakes(songId) {
    const res = await api(`/api/takes?songId=${songId}`);
    return res.ok ? res.json() : [];
  },
  async addTake(meta) {
    const form = new FormData();
    for (const [k, v] of Object.entries(meta)) form.set(k, String(v));
    const res = await api("/api/takes", { method: "POST", body: form });
    return res.ok ? res.json() : null;
  },
  async deleteTake(id) {
    await api(`/api/takes/${id}`, { method: "DELETE" });
  },
};

// ---------------------------------------------------------------- op deze computer

/** Een project zonder account, zoals het in de browseropslag staat. */
export type LocalProject = Song;

const all = <T,>(store: "projects" | "takemeta") => runIn<T[]>(store, "readonly", (s) => s.getAll());

export async function localProjects(): Promise<LocalProject[]> {
  try {
    return (await all<LocalProject>("projects")).sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
  } catch {
    return [];
  }
}

export async function localProject(id: string): Promise<LocalProject | null> {
  try {
    return (await runIn<LocalProject | undefined>("projects", "readonly", (s) => s.get(id))) ?? null;
  } catch {
    return null;
  }
}

export async function putLocalProject(p: LocalProject): Promise<void> {
  await runIn("projects", "readwrite", (s) => s.put(p, p.id));
}

export async function localTakes(songId: string): Promise<Take[]> {
  try {
    return (await all<Take>("takemeta"))
      .filter((t) => t.songId === songId)
      .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  } catch {
    return [];
  }
}

/** Een nieuw project op deze computer. */
export async function createLocalProject(p: { title: string; challengeId: string; data: SongData }): Promise<string> {
  const now = new Date();
  const id = crypto.randomUUID();
  await putLocalProject({ id, userId: null, title: p.title, challengeId: p.challengeId, data: p.data, createdAt: now, updatedAt: now });
  return id;
}

/**
 * Het project van deze computer af. Met `keepAudio` blijft het geluid staan,
 * voor als het project naar je account is gegaan en het geluid hier nodig blijft.
 */
export async function deleteLocalProject(id: string, keepAudio = false): Promise<void> {
  for (const t of await localTakes(id)) {
    await runIn("takemeta", "readwrite", (s) => s.delete(t.id));
    if (!keepAudio) await removeTake(t.id).catch(() => {});
  }
  await runIn("projects", "readwrite", (s) => s.delete(id));
}

export const localBackend: ProjectBackend = {
  local: true,
  ...browserAudio,
  async save(id, challengeId, title, data) {
    const old = await localProject(id);
    await putLocalProject({ id, userId: null, challengeId, title: title.slice(0, 120), data, createdAt: old?.createdAt ?? new Date(), updatedAt: new Date() });
  },
  listTakes: localTakes,
  async addTake(meta) {
    const row: Take = {
      id: crypto.randomUUID(),
      ...meta,
      durationMs: Math.round(meta.durationMs),
      startBar: Math.round(meta.startBar),
      barCount: Math.round(meta.barCount),
      bpm: Math.round(meta.bpm),
      lap: Math.round(meta.lap),
      offsetMs: Math.round(meta.offsetMs),
      storage: "local",
      file: "",
      createdAt: new Date(),
    };
    await runIn("takemeta", "readwrite", (s) => s.put(row, row.id));
    return row;
  },
  async deleteTake(id) {
    await runIn("takemeta", "readwrite", (s) => s.delete(id));
  },
};

/** Alle opnamegegevens op deze computer, om takes per project te tellen. */
export async function allLocalTakes(): Promise<Take[]> {
  try {
    return await all<Take>("takemeta");
  } catch {
    return [];
  }
}
