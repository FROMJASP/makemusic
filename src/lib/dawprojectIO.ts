"use client";

// DAWproject in de studio (docs/dawproject.md): het geluid ophalen, het bestand wegschrijven, en een
// .dawproject inlezen als nieuw project (een projectmap in de app, anders de browseropslag). Het
// rekenwerk staat in dawproject.ts.

import type { Take } from "@/db/schema";
import { readDawproject, writeDawproject, type ExportAudio, type ImportResult } from "./dawproject";
import { getTake, putTake, runIn } from "./takeStore";
import { hasEngine } from "./engine";
import { projectFiles, type ProjectFile } from "./projectFiles";
import { FolderProject, newProjectFile } from "./folderProject";
import { createLocalProject } from "./projectStore";
import { rememberRecent } from "./recentProjects";
import { pluginLibrary } from "./pluginLibrary";
import { saveFile } from "./bounce";
import { encodeWav } from "./wav";
import { FREE_PROJECT, type SongData } from "./song";

async function appVersion(): Promise<string> {
  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    return await getVersion();
  } catch {
    return "web";
  }
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "_").trim().slice(0, 80) || "Project";

/** Export: geeft het pad of de bestandsnaam en wat niet meeging. Null als de gebruiker annuleert. */
export async function exportDawproject(opts: { title: string; data: SongData; takes: readonly Take[]; pickTitle: string; from?: string | null }): Promise<{ where: string; notes: string[] } | null> {
  const used = new Set(Object.values(opts.data.regions ?? {}).flatMap((rs) => rs.map((r) => r.takeId)));
  const audio = new Map<string, ExportAudio>();
  for (const t of opts.takes) {
    if (!used.has(t.id)) continue;
    const blob = await getTake(t.id).catch(() => null);
    if (blob) audio.set(t.id, { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || t.mime || "audio/wav" });
  }
  const { bytes, notes } = writeDawproject({ title: opts.title, data: opts.data, takes: opts.takes, audio, appVersion: await appVersion() });
  const name = safeName(opts.title);
  if (hasEngine()) {
    // In de app: een map kiezen (vanaf 0.66.0), daar het bestand neerzetten en tonen.
    try {
      const dir = await projectFiles.exportPickFolder(opts.pickTitle, opts.from ?? null);
      if (!dir) return null;
      const path = await projectFiles.exportWrite(dir, null, name, "dawproject", bytes);
      void projectFiles.reveal(path).catch(() => {});
      return { where: path, notes };
    } catch (e) {
      if (!/not found|unknown/i.test(String(e))) throw e;
    }
  }
  saveFile(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }), `${name}.dawproject`);
  return { where: `${name}.dawproject`, notes };
}

/** Een .dawproject kiezen. In de app via het venster van het systeem (vanaf 0.73.0), anders een bestandskiezer. */
export async function pickDawproject(fallback: () => Promise<File | null>): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (hasEngine()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const buf = new Uint8Array(await invoke<ArrayBuffer>("dawproject_open", { title: "Import DAWproject" }));
      if (!buf.length) return null;
      const n = new DataView(buf.buffer).getUint32(0, true);
      return { name: new TextDecoder().decode(buf.subarray(4, 4 + n)), bytes: buf.subarray(4 + n) };
    } catch (e) {
      if (!/not found|unknown/i.test(String(e))) throw e;
    }
  }
  const f = await fallback();
  return f ? fileBytes(f) : null;
}

export async function fileBytes(f: File): Promise<{ name: string; bytes: Uint8Array }> {
  return { name: f.name.replace(/\.dawproject$/i, ""), bytes: new Uint8Array(await f.arrayBuffer()) };
}

/** Een plug-in op deze computer, uit de lijst van de laatste scan: zelfde id, anders zelfde naam. */
function findPlugin(format: string, id: string, name: string): string | null {
  const list = pluginLibrary()?.plugins ?? [];
  const same = list.filter((p) => p.format === format);
  return (same.find((p) => p.id.toLowerCase() === id.toLowerCase()) ?? same.find((p) => p.name === name))?.path ?? null;
}

/** Geluid dat de motor niet leest (flac, mp3, aiff) wordt hier een wav van 24 bit. */
async function asWav(bytes: Uint8Array, ext: string): Promise<{ bytes: Uint8Array; ext: string; mime: string } | null> {
  if (ext === "wav" || ext === "wave") return null;
  try {
    const ctx = new OfflineAudioContext(1, 1, 48000);
    const buf = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
    return { bytes: encodeWav(buf, 24), ext: "wav", mime: "audio/wav" };
  } catch {
    return null;
  }
}

export interface Imported {
  /** Waar het project nu staat: een studio-adres. */
  href: string;
  title: string;
  report: ImportResult["report"];
}

/**
 * Een .dawproject als nieuw project: in de app een map in `where` (het geluid in `Audio Files`), anders in
 * de browseropslag van deze computer.
 */
export async function importDawproject(src: { name: string; bytes: Uint8Array }, where: string | null, href: { file(path: string): string; local(id: string): string }, onStep?: (done: number, total: number) => void): Promise<Imported> {
  const res = readDawproject(src.bytes, { findPlugin });
  const title = res.title === "Imported project" && src.name ? src.name.slice(0, 120) : res.title;
  const audio: ImportResult["takes"] = [];
  for (const t of res.takes) {
    const wav = await asWav(t.bytes, t.ext);
    audio.push(wav ? { ...t, bytes: wav.bytes, ext: wav.ext, take: { ...t.take, mime: wav.mime } } : t);
  }
  const blobOf = (a: (typeof audio)[number]) => new File([a.bytes as Uint8Array<ArrayBuffer>], `${a.take.name}.${a.ext}`, { type: a.take.mime });
  const now = new Date().toISOString();

  if (where) {
    const pf: ProjectFile = {
      ...newProjectFile({ title, challengeId: FREE_PROJECT, data: res.data }),
      takes: audio.map((a) => ({ ...a.take, songId: "", createdAt: now })),
    };
    pf.takes = pf.takes.map((t) => ({ ...t, songId: pf.id }));
    const created = await projectFiles.create(where, title, pf);
    const fp = await FolderProject.open(created.file);
    let done = 0;
    for (const t of fp.takes()) {
      const a = audio.find((x) => x.take.id === t.id);
      if (a) await fp.backend.putAudio(t, blobOf(a));
      onStep?.(++done, audio.length);
    }
    rememberRecent(created.file, title);
    return { href: href.file(created.file), title, report: res.report };
  }

  const id = await createLocalProject({ title, challengeId: FREE_PROJECT, data: res.data });
  let done = 0;
  for (const a of audio) {
    const row: Take = { ...a.take, songId: id, storage: "local", createdAt: new Date() };
    await runIn("takemeta", "readwrite", (s) => s.put(row, row.id));
    await putTake(row.id, blobOf(a));
    onStep?.(++done, audio.length);
  }
  return { href: href.local(id), title, report: res.report };
}

/** De samenvatting na afloop, in een paar korte zinnen. */
export function importSummary(r: ImportResult["report"]): string {
  const parts = [`${r.tracks.length} track${r.tracks.length === 1 ? "" : "s"}${r.tracks.length ? `: ${r.tracks.slice(0, 12).join(", ")}${r.tracks.length > 12 ? ", ..." : ""}` : ""}.`];
  if (r.missing.length) parts.push(`Missing audio: ${r.missing.slice(0, 8).join(", ")}${r.missing.length > 8 ? ` and ${r.missing.length - 8} more` : ""}.`);
  if (r.plugins.length) parts.push(`Plug-ins not found on this computer: ${r.plugins.slice(0, 8).join(", ")}.`);
  if (r.skipped.length) parts.push(`Skipped: ${r.skipped.join(", ")}.`);
  return parts.join(" ");
}
