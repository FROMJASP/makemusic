// De brug naar projectmappen op schijf (docs/projectmappen.md). Alleen in de
// desktop-app vanaf 0.15.0; de commando's staan in src-tauri/src/projects.rs en
// het rekenwerk in de crate ohmydaw-project.
//
// Paden die het scherm hier doorgeeft, controleert de app altijd zelf: alleen de
// standaardmap en mappen die de gebruiker in een venster koos.

import type { InvokeArgs } from "@tauri-apps/api/core";
import type { SongData } from "@/lib/song";
import type { Take } from "@/db/schema";
import { hasEngine } from "@/lib/engine";
import type { ProjectVersion } from "@/lib/versions";

/** Vanaf deze versie van de app bestaan de commando's. */
export const FOLDERS_MIN_VERSION = "0.15.0";

export const PROJECT_FORMAT = 1;

/** Wat er in `My Song.ohmydaw` staat. */
export interface ProjectFile {
  format: number;
  id: string;
  title: string;
  challengeId: string;
  data: SongData;
  /** De takes; `file` is het pad binnen de map (`Audio Files/...wav`). */
  takes: (Omit<Take, "createdAt"> & { createdAt: string })[];
  createdAt: string;
  updatedAt: string;
}

export interface Created {
  dir: string;
  file: string;
}

export type LockState = { state: "free" } | { state: "mine" } | { state: "other"; computer: string; age: number };

/** Kent de app `project_write_raw`? null: nog niet geprobeerd. */
let rawWrite: boolean | null = null;

async function call<T>(cmd: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args, headers ? { headers } : undefined);
}

function newer(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return true;
}

/** Of deze app projectmappen kan (desktop-app, nieuw genoeg). */
export async function canUseFolders(): Promise<boolean> {
  if (!hasEngine()) return false;
  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    return newer(await getVersion(), FOLDERS_MIN_VERSION);
  } catch {
    return false;
  }
}

/** Lokale tijd voor de naam van een versie: `2026-12-01 1530`. */
export function localStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`;
}

/** De map van een projectbestand. */
export function dirOf(file: string): string {
  const i = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return i > 0 ? file.slice(0, i) : file;
}

export const projectFiles = {
  defaultDir: () => call<string>("project_default_dir"),
  /** Venster: een map kiezen. Null als de gebruiker annuleert. */
  pickFolder: (title: string) => call<string | null>("project_pick_folder", { title }),
  /** Venster: een project openen. Null als de gebruiker annuleert. */
  pickFile: (title: string) => call<string | null>("project_pick_file", { title }),
  create: (parent: string, name: string, project: ProjectFile) =>
    call<Created>("project_create", { parent, name, json: JSON.stringify(project) }),
  read: async (file: string) => JSON.parse(await call<string>("project_read", { file })) as ProjectFile,
  /** Als ruwe bytes (vanaf 0.45.0, `project_write_raw`); een oudere app kent dat niet en krijgt de json als string. */
  write: async (file: string, project: ProjectFile) => {
    const json = JSON.stringify(project);
    if (rawWrite !== false) {
      try {
        await call<void>("project_write_raw", new TextEncoder().encode(json), { "x-file": encodeURIComponent(file), "x-stamp": encodeURIComponent(localStamp()) });
        rawWrite = true;
        return;
      } catch (e) {
        // Alleen terugvallen als de app het commando niet kent; een echte fout (schijf vol) gaat door.
        if (rawWrite === true || !/not found|unknown/i.test(String(e))) throw e;
        rawWrite = false;
      }
    }
    await call<void>("project_write", { file, json, stamp: localStamp() });
  },
  /** Ongebruikt geluid uit `Audio Files` echt weggooien; geeft de vrijgekomen bytes. */
  deleteAudio: (dir: string, rels: string[]) => call<number>("project_audio_delete", { dir, rels }),
  /** De ruwe opnames die de app 14 dagen bewaart nu weggooien (niet tijdens opnemen). */
  clearRecordings: () => call<number>("recordings_clear"),
  /** Geluid in `Audio Files` (of `Bounces`); geeft het pad binnen het project. */
  writeAudio: (dir: string, name: string, ext: string, bytes: Uint8Array, sub: "Audio Files" | "Bounces" | "Video" = "Audio Files") =>
    call<string>("project_audio_write", bytes, {
      "x-dir": encodeURIComponent(dir),
      "x-sub": encodeURIComponent(sub),
      "x-name": encodeURIComponent(name),
      "x-ext": encodeURIComponent(ext),
    }),
  readAudio: (dir: string, rel: string) => call<ArrayBuffer>("project_audio_read", { dir, rel }),
  /** Video-export (docs/videoexport.md): beeld uit `video` plus de mix (wav) als `Bounces/<name>.mov`; vanaf app 0.196.0. */
  videoExport: (dir: string, video: string, name: string, wav: Uint8Array) =>
    call<string>("project_video_export", wav, {
      "x-dir": encodeURIComponent(dir),
      "x-video": encodeURIComponent(video),
      "x-name": encodeURIComponent(name),
    }),
  missing: (dir: string, rels: string[]) => call<string[]>("project_missing", { dir, rels }),
  exists: (files: string[]) => call<boolean[]>("project_exists", { files }),
  lockState: (dir: string) => call<LockState>("project_lock_state", { dir }),
  lock: (dir: string) => call<void>("project_lock", { dir }),
  unlock: (dir: string) => call<void>("project_unlock", { dir }),
  reveal: (path: string) => call<void>("project_reveal", { path }),
  /** Eerdere versies (docs/versions.md), nieuwste eerst; vanaf app 0.195.0. */
  versions: (file: string) => call<ProjectVersion[]>("project_versions", { file }),
  readVersion: async (file: string, name: string) => JSON.parse(await call<string>("project_version_read", { file, name })) as ProjectFile,
  backupNow: (file: string) => call<void>("project_backup_now", { file, stamp: localStamp() }),
  /** Venster: een map voor een export (vanaf 0.66.0). Die map mag daarna. */
  exportPickFolder: (title: string, from: string | null) => call<string | null>("export_pick_folder", { title, from }),
  /** Een exportbestand in een gekozen map (eventueel in submap `sub`); geeft het volledige pad. */
  exportWrite: (dir: string, sub: string | null, name: string, ext: string, bytes: Uint8Array) =>
    call<string>("export_write", bytes, {
      "x-dir": encodeURIComponent(dir),
      ...(sub ? { "x-sub": encodeURIComponent(sub) } : {}),
      "x-name": encodeURIComponent(name),
      "x-ext": encodeURIComponent(ext),
    }),
  /** Een take uit de ruwe opname rechtstreeks als wav in het project. */
  takeToProject: (a: { path: string; channels: number[]; from: number; to: number; take: string; dir: string; name: string }) =>
    call<string>("engine_take_to_project", a),
};
