"use client";

// Projecttemplates op deze computer en, met een account, op de server
// (`users.prefs.templates`), zoals de workspaces (src/lib/workspace.ts). De regels
// staan in templateClean.ts; daar ook wat erin gaat en wat niet.

import { useSyncExternalStore } from "react";
import { api } from "./api";
import { notePrefsResponse, prefsAllowed } from "./prefsAccount";
import { defaultKit } from "./drums";
import { newEffect } from "./effects";
import { auxEffect } from "./sends";
import { cleanTemplateData, cleanTemplateSync, mergeTemplates, templateFromSong, type ProjectTemplate, type TemplateData, type TemplateSync } from "./templateClean";
import type { SongData } from "./song";

export type { ProjectTemplate, TemplateData } from "./templateClean";

const fx = (type: "eq" | "comp" | "limiter", params: Record<string, number> = {}) => {
  const e = newEffect(type);
  return { ...e, params: { ...e.params, ...params } };
};

/** Ingebouwd; de data wordt bij elk gebruik opnieuw gemaakt (nieuwe id's). */
export const BUILT_IN_TEMPLATES: { id: string; name: string; make(): TemplateData }[] = [
  {
    id: "band",
    name: "Band",
    make: () => ({
      key: { tonic: "C", mode: "major" },
      bpm: 120,
      sections: [{ name: "A", bars: 16 }],
      tracks: [
        { id: "drums", name: "Drums", channel: 0, armed: false, instrument: { type: "drums" }, drums: defaultKit("Pattern 1") },
        { id: "bass", name: "Bass", channel: 0, armed: false, inserts: [fx("comp", { threshold: -20 })] },
        { id: "gtr", name: "Guitar", channel: 1, armed: false, sends: [{ id: "s-gtr", to: "verb", db: -12 }] },
        { id: "vox", name: "Vocals", channel: 2, armed: false, inserts: [fx("eq", { b1on: 1, b1freq: 90 }), fx("comp")], sends: [{ id: "s-vox", to: "verb", db: -6 }] },
        { id: "verb", name: "Verb", channel: 0, armed: false, kind: "audio", inserts: [auxEffect("reverb", crypto.randomUUID())] },
      ],
      drumClips: { drums: [{ id: crypto.randomUUID(), patternId: "p1", start: 0, bars: 16 }] },
      mix: { masterInserts: [fx("limiter")] },
    }),
  },
  {
    id: "podcast",
    name: "Podcast",
    make: () => ({
      key: { tonic: "C", mode: "major" },
      bpm: 120,
      sections: [{ name: "A", bars: 16 }],
      tracks: ["Host", "Guest"].map((name, i) => ({
        id: `v${i}`, name, channel: i, armed: false,
        inserts: [fx("eq", { b1on: 1, b1freq: 80 }), fx("comp", { threshold: -24 })],
      })),
      mix: { masterInserts: [fx("limiter")] },
    }),
  },
];

// ---------------------------------------------------------------- bewaren

const OWN = "ohmydaw-templates";
const DELETED = "ohmydaw-templates-deleted";
const listeners = new Set<() => void>();
let snap: TemplateSync | null = null;

function read(): TemplateSync {
  if (snap) return snap;
  try {
    snap = cleanTemplateSync({ own: JSON.parse(localStorage.getItem(OWN) ?? "[]"), deleted: JSON.parse(localStorage.getItem(DELETED) ?? "[]") });
  } catch {
    snap = { own: [], deleted: [] };
  }
  return snap;
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;

/** Geeft false als deze computer hem niet kon bewaren (vol). */
function write(next: TemplateSync, opts: { fromServer?: boolean } = {}): boolean {
  snap = next;
  let ok = true;
  try {
    localStorage.setItem(OWN, JSON.stringify(next.own));
    localStorage.setItem(DELETED, JSON.stringify(next.deleted));
  } catch {
    ok = false;
  }
  listeners.forEach((l) => l());
  if (!opts.fromServer) {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void pushTemplates(), 800);
  }
  return ok;
}

async function pushTemplates(): Promise<void> {
  if (!prefsAllowed()) return;
  try {
    const r = notePrefsResponse(await api("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ templates: read() }) }));
    if (!r.ok) return;
    const j = (await r.json()) as { templates?: unknown };
    if (j.templates) adopt(cleanTemplateSync(j.templates));
  } catch {}
}

function adopt(server: TemplateSync) {
  const here = read();
  const merged = mergeTemplates(here, server);
  if (JSON.stringify(merged) !== JSON.stringify(here)) write(merged, { fromServer: true });
}

/** Met een account: de templates van de server erbij, en die van hier erheen. */
export async function pullTemplates(): Promise<void> {
  try {
    const r = await api("/api/prefs");
    if (!r.ok) return;
    const j = (await r.json()) as { templates?: unknown };
    const server = cleanTemplateSync(j.templates);
    adopt(server);
    if (JSON.stringify(mergeTemplates(server, read())) !== JSON.stringify(server)) void pushTemplates();
  } catch {}
}

const EMPTY: TemplateSync = { own: [], deleted: [] };
export function useTemplates(): ProjectTemplate[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => read().own,
    () => EMPTY.own,
  );
}

/** De data van een template om een project mee te beginnen; null is leeg. */
export function templateData(id: string): TemplateData | null {
  const b = BUILT_IN_TEMPLATES.find((t) => t.id === id);
  if (b) return b.make();
  return read().own.find((t) => t.id === id)?.data ?? null;
}

const newTplId = () => `tpl-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Het open project bewaren als template. Null als deze computer vol is. */
export function saveTemplate(name: string, song: SongData, withClips: boolean): ProjectTemplate | null {
  const t: ProjectTemplate = { id: newTplId(), name: name.slice(0, 60), data: templateFromSong(song, withClips) };
  const cur = read();
  if (!write({ ...cur, own: [...cur.own, t] })) {
    write(cur);
    return null;
  }
  return t;
}

export function renameTemplate(id: string, name: string) {
  const cur = read();
  write({ ...cur, own: cur.own.map((t) => (t.id === id ? { ...t, name: name.slice(0, 60) } : t)) });
}

export function deleteTemplate(id: string) {
  const cur = read();
  write({ own: cur.own.filter((t) => t.id !== id), deleted: [...cur.deleted.filter((d) => d !== id), id] });
}

// ---------------------------------------------------------------- bestand

/** Als bestand: `<naam>.omdtemplate` (json). */
export function exportTemplate(t: ProjectTemplate): Blob {
  return new Blob([JSON.stringify({ ohmydawTemplate: 1, name: t.name, data: t.data }, null, 1)], { type: "application/json" });
}

/** Een bestand inlezen; een nieuw id, zodat het naast een gelijke staat. Null als het geen template is. */
export async function importTemplate(file: File): Promise<ProjectTemplate | null> {
  try {
    const j = JSON.parse(await file.text()) as { name?: unknown; data?: unknown };
    const data = cleanTemplateData(j.data);
    if (!data) return null;
    const name = typeof j.name === "string" && j.name.trim() ? j.name : file.name.replace(/\.[^.]+$/, "");
    const t: ProjectTemplate = { id: newTplId(), name: name.slice(0, 60), data };
    const cur = read();
    if (!write({ ...cur, own: [...cur.own, t] })) {
      write(cur);
      return null;
    }
    return t;
  } catch {
    return null;
  }
}

/** Het bestand van een template downloaden. */
export function downloadTemplate(t: ProjectTemplate) {
  const url = URL.createObjectURL(exportTemplate(t));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${t.name.replace(/[\\/:*?"<>|]+/g, "_") || "template"}.omdtemplate`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
