"use client";

// Waar een project bewaard wordt. Met een account op de server (alleen de
// gegevens, nooit het geluid); zonder account alles op deze computer, in
// dezelfde browseropslag als de opnames. Het Edit-venster praat alleen met deze
// laag en weet verder niet waar het project staat.

import type { Song, Take } from "@/db/schema";
import type { SongData } from "@/lib/song";
import { putTake, removeTake, runIn } from "@/lib/takeStore";
import { api } from "@/lib/api";
import { diff, apply, rebase, type Op } from "@/lib/songPatch";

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
  /** Het project gaat open: wat er nu staat (de basis voor opslaan met alleen de wijziging). */
  opened?(song: Song): void;
  save(id: string, challengeId: string, title: string, data: SongData): Promise<void>;
  /**
   * Het venster gaat dicht of herlaadt terwijl er nog iets niet opgeslagen is: nu
   * meteen versturen, zonder te wachten (keepalive). Beste poging; `save` blijft de weg.
   */
  flush?(id: string, challengeId: string, title: string, data: SongData): void;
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
  /**
   * Alleen een projectmap: de motor maakt nieuw geluid (freeze, bounce, bewerken) en schrijft het zelf
   * in `Audio Files`; `make` krijgt de map en een naam en geeft het pad binnen het project.
   */
  engineTake?(take: Take, make: (dir: string, name: string) => Promise<string>): Promise<void>;
  /** Alleen een projectmap: een video in `Video` zetten (videospoor); geeft het pad binnen het project. */
  putVideo?(video: { id: string; name: string; mime: string }, file: Blob): Promise<string>;
  /** Alleen een projectmap: een video lezen. */
  getVideo?(rel: string, mime: string): Promise<Blob | null>;
  /** Alleen een projectmap: de map zelf (voor het pad in het exportvenster). */
  dir?: string;
  /** Alleen een projectmap: de map in Finder of Verkenner tonen. */
  reveal?(): Promise<void>;
  /** Alleen een projectmap: een export in `Bounces` zetten en die map tonen. Geeft de naam binnen het project. */
  saveBounce?(file: Blob, name: string, reveal?: boolean): Promise<string>;
  /** Alleen een projectmap: de eerdere versies (docs/versions.md), nieuwste eerst. */
  versions?(): Promise<import("./versions").ProjectVersion[]>;
  /** Alleen een projectmap: een eerdere versie lezen. */
  readVersion?(name: string): Promise<{ title: string; data: SongData }>;
  /** Alleen een projectmap: wat er nu staat meteen als versie bewaren (na de lopende opslag). */
  backupNow?(): Promise<void>;
  /** Alleen een projectmap: video-export (docs/videoexport.md), het beeld plus de mix in `Bounces`; geeft het pad. */
  exportVideo?(video: string, name: string, wav: Uint8Array): Promise<string>;
}

const browserAudio = {
  putAudio: (take: Take, blob: Blob) => putTake(take.id, blob).then(() => undefined),
  removeAudio: (take: Take) => removeTake(take.id).then(() => undefined),
  purgeAudio: (take: Take) => removeTake(take.id).then(() => 0),
};

// ---------------------------------------------------------------- op de server

/**
 * Wat de server van een project heeft, voor zover dit venster weet: de stand die
 * het laatst is aangekomen en zijn versie. Opslaan stuurt alleen het verschil
 * daarmee (`PATCH`, src/lib/songPatch.ts). Eén opslag tegelijk per project, zodat
 * een oudere nooit na een nieuwere aankomt.
 */
type Sent = { data: SongData; title: string; version: number | null };
const sent = new Map<string, Sent>();
const queue = new Map<string, Promise<unknown>>();
/** Meer bewerkingen dan dit: het hele project is dan net zo goed. */
const MAX_OPS = 5000;
/** Een server zonder PATCH (ouder dan 3-12-2026): niet elke keer opnieuw proberen. */
let noPatch = false;

/** Voor de tests en het meten: hoe de laatste opslag ging. */
export const saveStats = { mode: "" as "" | "patch" | "rebase" | "full" | "none", bytes: 0, ops: 0 };

async function putWhole(id: string, title: string, data: SongData): Promise<void> {
  const body = JSON.stringify({ title, data });
  const res = await api(`/api/songs/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
  if (!res.ok) throw new Error(`opslaan: ${res.status}`);
  const j = (await res.json().catch(() => ({}))) as { version?: number };
  sent.set(id, { data: structuredClone(data), title, version: typeof j.version === "number" ? j.version : null });
  Object.assign(saveStats, { mode: "full", bytes: body.length, ops: 0 });
}

async function patch(id: string, base: number, title: string | undefined, ops: Op[]): Promise<Response> {
  const body = JSON.stringify({ base, ops, ...(title !== undefined ? { title } : {}) });
  saveStats.bytes = body.length;
  return api(`/api/songs/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body });
}

async function saveToServer(id: string, title: string, data: SongData): Promise<void> {
  const was = sent.get(id);
  if (!was || was.version === null || noPatch) return putWhole(id, title, data);
  const ops = diff(was.data, data);
  const newTitle = title !== was.title ? title : undefined;
  if (!ops.length && newTitle === undefined) {
    Object.assign(saveStats, { mode: "none", bytes: 0, ops: 0 });
    return;
  }
  if (ops.length > MAX_OPS) return putWhole(id, title, data);
  saveStats.ops = ops.length;
  let res = await patch(id, was.version, newTitle, ops);
  if (res.status === 405 || res.status === 404) {
    // Geen PATCH op deze server: zoals vroeger het hele project.
    if (res.status === 405) noPatch = true;
    return putWhole(id, title, data);
  }
  if (res.status === 409) {
    // Een ander venster of een andere computer sloeg intussen op. Onze wijziging op
    // hun versie zetten, zodat allebei blijft staan; past dat niet, dan het geheel
    // (dan wint dit venster, zoals vroeger bij elke opslag).
    const now = await api(`/api/songs/${id}`).catch(() => null);
    const row = now?.ok ? ((await now.json()) as { data: SongData; version?: number }) : null;
    let ok = false;
    if (row && typeof row.version === "number") {
      try {
        const moved = rebase(ops, was.data, row.data);
        apply(structuredClone(row.data), moved);
        res = await patch(id, row.version, title, moved);
        ok = res.ok;
      } catch {}
    }
    if (!ok) return putWhole(id, title, data);
    saveStats.mode = "rebase";
  } else if (!res.ok) throw new Error(`opslaan: ${res.status}`);
  else saveStats.mode = "patch";
  const j = (await res.json().catch(() => ({}))) as { version?: number };
  sent.set(id, { data: structuredClone(data), title, version: typeof j.version === "number" ? j.version : null });
}

export const serverBackend: ProjectBackend = {
  local: false,
  ...browserAudio,
  opened(song) {
    const v = (song as { version?: unknown }).version;
    sent.set(song.id, { data: structuredClone(song.data), title: song.title, version: typeof v === "number" ? v : null });
  },
  flush(id, _challengeId, title, data) {
    const was = sent.get(id);
    let method = "PUT";
    let body: string;
    if (was && was.version !== null && !noPatch) {
      const ops = diff(was.data, data);
      if (!ops.length && title === was.title) return;
      // `force`: ook als een opslag die nu onderweg is al aankwam (de bewerkingen zetten waarden, dus dubbel kan geen kwaad).
      method = "PATCH";
      body = JSON.stringify({ base: was.version, force: true, ops, title });
    } else body = JSON.stringify({ title, data });
    // Een keepalive-verzoek mag hoogstens 64 KB zijn; een wijziging is bijna altijd veel kleiner.
    if (body.length > 60_000) return;
    void api(`/api/songs/${id}`, { method, keepalive: true, headers: { "Content-Type": "application/json" }, body }).catch(() => {});
  },
  save(id, _challengeId, title, data) {
    // Achter de vorige aan; een mislukte vorige houdt deze niet tegen.
    const run = (queue.get(id) ?? Promise.resolve()).catch(() => {}).then(() => saveToServer(id, title, data));
    queue.set(id, run);
    return run;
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
  await putLocalProject({ id, userId: null, title: p.title, challengeId: p.challengeId, data: p.data, version: 0, createdAt: now, updatedAt: now });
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
    await putLocalProject({ id, userId: null, challengeId, title: title.slice(0, 120), data, version: 0, createdAt: old?.createdAt ?? new Date(), updatedAt: new Date() });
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
