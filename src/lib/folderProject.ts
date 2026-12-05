"use client";

// Een project als map op schijf (docs/projectmappen.md, stap 2). Houdt het
// projectbestand in het geheugen, schrijft het bij elke wijziging weg (één
// tegelijk, altijd de nieuwste) en zet geluid als bestand in `Audio Files`.
// Het Edit-venster praat er via `ProjectBackend` mee, net als met de server of
// de browseropslag.

import type { Song, Take } from "@/db/schema";
import type { SongData } from "@/lib/song";
import { FREE_PROJECT } from "@/lib/song";
import type { ProjectBackend } from "@/lib/projectStore";
import type { AudioSource } from "@/lib/takeStore";
import { dirOf, PROJECT_FORMAT, projectFiles, type ProjectFile } from "@/lib/projectFiles";

type FileTake = ProjectFile["takes"][number];

const toTake = (t: FileTake): Take => ({ ...t, createdAt: new Date(t.createdAt) });
const toFileTake = (t: Take): FileTake => ({ ...t, createdAt: new Date(t.createdAt).toISOString() });

/** Een nieuw, leeg projectbestand. */
export function newProjectFile(p: { title: string; challengeId?: string; data: SongData }): ProjectFile {
  const now = new Date().toISOString();
  return { format: PROJECT_FORMAT, id: crypto.randomUUID(), title: p.title, challengeId: p.challengeId ?? FREE_PROJECT, data: p.data, takes: [], createdAt: now, updatedAt: now };
}

/** Extensie bij een mime-type of bestandsnaam. */
export function audioExt(mime: string, name = ""): string {
  const fromName = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const m = mime.toLowerCase();
  if (m.includes("wav")) return "wav";
  if (m.includes("webm")) return "webm";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("mp4") || m.includes("aac") || m.includes("m4a")) return "m4a";
  if (m.includes("flac")) return "flac";
  if (m.includes("aif")) return "aiff";
  return "wav";
}

export class FolderProject {
  readonly file: string;
  readonly dir: string;
  private proj: ProjectFile;
  private writing: Promise<void> | null = null;
  private again = false;
  private onError: (e: unknown) => void = () => {};

  private constructor(file: string, proj: ProjectFile) {
    this.file = file;
    this.dir = dirOf(file);
    this.proj = proj;
    // Het pad van de map voor het exportvenster (de velden hierboven bestaan pas na de initialisatie van `backend`).
    this.backend.dir = this.dir;
  }

  static async open(file: string): Promise<FolderProject> {
    const p = await projectFiles.read(file);
    if (typeof p !== "object" || !p || !p.data || !Array.isArray(p.data.sections)) throw new Error("not an OhMyDAW project");
    if ((p.format ?? 1) > PROJECT_FORMAT) throw new Error("newer");
    return new FolderProject(file, { ...p, id: p.id || crypto.randomUUID(), takes: Array.isArray(p.takes) ? p.takes : [] });
  }

  /** Wordt aangeroepen als wegschrijven mislukt (statusbalk). */
  setOnError(fn: (e: unknown) => void) {
    this.onError = fn;
  }

  get title() {
    return this.proj.title;
  }

  song(): Song {
    const p = this.proj;
    return { id: p.id, userId: null, title: p.title, challengeId: p.challengeId, data: p.data, version: 0, createdAt: new Date(p.createdAt), updatedAt: new Date(p.updatedAt) };
  }

  takes(): Take[] {
    return this.proj.takes.map(toTake);
  }

  /** Wegschrijven; één tegelijk en daarna nog eens als er intussen iets veranderde. */
  persist(): Promise<void> {
    if (this.writing) {
      this.again = true;
      return this.writing;
    }
    const run = async () => {
      do {
        this.again = false;
        this.proj.updatedAt = new Date().toISOString();
        await projectFiles.write(this.file, this.proj);
      } while (this.again);
    };
    this.writing = run()
      .catch((e) => {
        this.onError(e);
        throw e;
      })
      .finally(() => {
        this.writing = null;
      });
    return this.writing;
  }

  private trackName(id: string): string {
    return this.proj.data.tracks?.find((t) => t.id === id)?.name ?? "";
  }

  private audioName(take: Take): string {
    const track = this.trackName(take.trackId);
    return [track, take.name, take.id.slice(0, 8)].filter(Boolean).join(" - ");
  }

  private setFile(id: string, rel: string, mime?: string) {
    this.proj.takes = this.proj.takes.map((t) => (t.id === id ? { ...t, file: rel, storage: "folder", ...(mime ? { mime } : {}) } : t));
  }

  readonly source: AudioSource = {
    owns: (id) => this.proj.takes.some((t) => t.id === id),
    get: async (id) => {
      const t = this.proj.takes.find((x) => x.id === id);
      if (!t?.file) return null;
      try {
        const bytes = await projectFiles.readAudio(this.dir, t.file);
        return new Blob([bytes], { type: t.mime || "audio/wav" });
      } catch {
        return null;
      }
    },
    location: (id) => {
      const t = this.proj.takes.find((x) => x.id === id);
      return t?.file ? { dir: this.dir, rel: t.file } : null;
    },
    has: async (id) => {
      const t = this.proj.takes.find((x) => x.id === id);
      if (!t?.file) return false;
      try {
        return (await projectFiles.missing(this.dir, [t.file])).length === 0;
      } catch {
        return false;
      }
    },
  };

  readonly backend: ProjectBackend = {
    reveal: () => projectFiles.reveal(this.file),
    versions: () => projectFiles.versions(this.file),
    exportVideo: (video, name, wav) => projectFiles.videoExport(this.dir, video, name, wav),
    readVersion: (name) => projectFiles.readVersion(this.file, name),
    backupNow: async () => {
      if (this.writing) await this.writing.catch(() => {});
      await projectFiles.backupNow(this.file);
    },
    local: true,
    save: async (_id, challengeId, title, data) => {
      this.proj = { ...this.proj, challengeId, title: title.slice(0, 120), data };
      await this.persist();
    },
    // Venster dicht: het verzoek gaat meteen naar de app, die schrijft ook als het scherm weg is.
    flush: (_id, challengeId, title, data) => {
      this.proj = { ...this.proj, challengeId, title: title.slice(0, 120), data };
      void this.persist().catch(() => {});
    },
    listTakes: async () => this.takes(),
    addTake: async (meta) => {
      const row: Take = {
        id: crypto.randomUUID(),
        ...meta,
        durationMs: Math.round(meta.durationMs),
        startBar: Math.round(meta.startBar),
        barCount: Math.round(meta.barCount),
        bpm: Math.round(meta.bpm),
        lap: Math.round(meta.lap),
        offsetMs: Math.round(meta.offsetMs),
        storage: "folder",
        file: "",
        createdAt: new Date(),
      };
      this.proj.takes = [...this.proj.takes, toFileTake(row)];
      await this.persist();
      return row;
    },
    deleteTake: async (id) => {
      this.proj.takes = this.proj.takes.filter((t) => t.id !== id);
      await this.persist();
    },
    putAudio: async (take, blob) => {
      const name = blob instanceof File ? blob.name : "";
      const rel = await projectFiles.writeAudio(this.dir, this.audioName(take), audioExt(blob.type, name), new Uint8Array(await blob.arrayBuffer()));
      this.setFile(take.id, rel, blob.type || undefined);
      await this.persist();
    },
    // Een video in `Video` (apps van voor 0.58.0 kennen die map niet: dan `Audio Files`).
    putVideo: async (v, file) => {
      const name = file instanceof File ? file.name : v.name;
      const ext = audioExt(v.mime, name);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const base = v.name.replace(/\.[^.]+$/, "");
      return projectFiles.writeAudio(this.dir, base, ext, bytes, "Video").catch(() => projectFiles.writeAudio(this.dir, base, ext, bytes));
    },
    getVideo: async (rel, mime) => {
      try {
        return new Blob([await projectFiles.readAudio(this.dir, rel)], { type: mime || "video/mp4" });
      } catch {
        return null;
      }
    },
    saveBounce: async (file, name, reveal = true) => {
      const ext = audioExt(file.type, name);
      const rel = await projectFiles.writeAudio(this.dir, name.replace(/\.[^.]+$/, ""), ext, new Uint8Array(await file.arrayBuffer()), "Bounces");
      if (reveal) void projectFiles.reveal(`${this.dir}/${rel}`).catch(() => {});
      return rel;
    },
    // Het bestand blijft staan: weggooien uit het project is niet weggooien van schijf.
    removeAudio: async () => {},
    // Opruimen gooit het bestand wel weg (alleen in Audio Files, zie project::audio_delete).
    purgeAudio: async (take) => {
      const t = this.proj.takes.find((x) => x.id === take.id);
      return t?.file ? projectFiles.deleteAudio(this.dir, [t.file]) : 0;
    },
    engineTake: async (take, make) => {
      const rel = await make(this.dir, this.audioName(take));
      this.setFile(take.id, rel, "audio/wav");
      await this.persist();
    },
    nativeTake: async (take, rec) => {
      const rel = await projectFiles.takeToProject({ ...rec, take: take.id, dir: this.dir, name: this.audioName(take) });
      this.setFile(take.id, rel, "audio/wav");
      await this.persist();
      return true;
    },
  };
}
