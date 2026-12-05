"use client";

// De samplebibliotheek: mappen op deze computer waar je samples staan, ook
// cloudmappen die Dropbox, Google Drive, iCloud of OneDrive op je schijf
// synchroniseert. Ze horen bij deze computer, niet bij een project: een project
// krijgt pas een kopie als je een sample erin zet (zie importFiles in de studio).
//
// Twee bronnen, met dezelfde vorm naar buiten:
// - "handle": een map via de File System Access API (Chrome, Edge). De browser
//   onthoudt hem; na herladen vraagt hij eenmalig opnieuw om toestemming.
// - "list": een map gekozen met een gewoon bestandsvenster (Safari, Firefox).
//   Die geldt alleen tot je de pagina sluit.
// - "disk": in de desktop-app (vanaf 0.69.0) kiest de app de map in een venster
//   van het systeem en leest hij zelf van schijf (src-tauri/src/samples.rs). Die
//   blijft staan, ook na het sluiten van de app.

import { runIn } from "@/lib/takeStore";
import { hasEngine } from "@/lib/engine";

export const AUDIO_EXT = /\.(wav|wave|aiff?|mp3|flac|ogg|oga|opus|m4a|aac|caf|midi?)$/i;

export interface SampleNode {
  kind: "dir" | "file";
  name: string;
  /** Uniek in de bibliotheek: bron plus pad. */
  path: string;
}

export interface SampleRoot {
  id: string;
  name: string;
  kind: "handle" | "list" | "disk";
}

// Minimale typen voor de File System Access API; TypeScript kent ze nog niet allemaal.
type PermState = "granted" | "denied" | "prompt";
interface DirHandle {
  kind: "directory";
  name: string;
  values(): AsyncIterable<DirHandle | FileHandle>;
  getDirectoryHandle(name: string): Promise<DirHandle>;
  getFileHandle(name: string): Promise<FileHandle>;
  queryPermission?(o: { mode: "read" }): Promise<PermState>;
  requestPermission?(o: { mode: "read" }): Promise<PermState>;
}
interface FileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}
type Picker = (o?: { mode?: "read"; id?: string }) => Promise<DirHandle>;

/** Kan deze browser een map onthouden? */
export function canKeepFolders(): boolean {
  return typeof window !== "undefined" && typeof (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker === "function";
}

// ---------------------------------------------------------------- schijf (de app)

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

/** Id van een schijfmap naar zijn pad (een id bevat nooit een "/"). */
const disks = new Map<string, string>();
let diskOk: Promise<boolean> | null = null;
const SEP = /[\\/]/;
const diskId = (abs: string) => `disk-${abs.split("").reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0}`;
const baseName = (abs: string) => abs.split(SEP).filter(Boolean).pop() ?? abs;

/** Kent deze app de samplemappen van schijf? (alleen de desktop-app vanaf 0.69.0) */
export function hasDisk(): Promise<boolean> {
  if (!diskOk) diskOk = hasEngine() ? call<string[]>("samples_roots").then(() => true, () => false) : Promise.resolve(false);
  return diskOk;
}

async function diskRoots(): Promise<SampleRoot[]> {
  if (!(await hasDisk())) return [];
  const list = await call<string[]>("samples_roots").catch(() => [] as string[]);
  return list.map((abs) => {
    const id = diskId(abs);
    disks.set(id, abs);
    return { id, name: baseName(abs), kind: "disk" as const };
  });
}

/** Het absolute pad achter een bibliotheekpad van een schijfmap. */
function diskPath(root: string, parts: string[]): string | null {
  const abs = disks.get(root);
  if (!abs) return null;
  const sep = abs.includes("\\") && !abs.includes("/") ? "\\" : "/";
  return [abs.replace(/[\\/]+$/, ""), ...parts].join(sep);
}

/** Een map kiezen in een venster van de app. Null als je annuleert of het niet kan. */
export async function pickDiskFolder(title: string): Promise<SampleRoot | null> {
  if (!(await hasDisk())) return null;
  const abs = await call<string | null>("samples_pick", { title }).catch(() => null);
  if (!abs) return null;
  const id = diskId(abs);
  disks.set(id, abs);
  return { id, name: baseName(abs), kind: "disk" };
}

// ---------------------------------------------------------------- bronnen

interface Stored {
  id: string;
  name: string;
  handle: DirHandle;
  added: number;
}

/** Mappen uit een gewoon bestandsvenster: alleen in het geheugen. */
const lists = new Map<string, { name: string; files: File[] }>();
const handles = new Map<string, DirHandle>();

export async function listRoots(): Promise<SampleRoot[]> {
  let stored: Stored[] = [];
  try {
    stored = await runIn<Stored[]>("folders", "readonly", (s) => s.getAll());
  } catch {
    stored = [];
  }
  for (const r of stored) handles.set(r.id, r.handle);
  return [
    ...(await diskRoots()),
    ...stored.sort((a, b) => a.added - b.added).map((r) => ({ id: r.id, name: r.name, kind: "handle" as const })),
    ...[...lists.entries()].map(([id, l]) => ({ id, name: l.name, kind: "list" as const })),
  ];
}

/** Een map kiezen met de File System Access API en onthouden. Null als je annuleert. */
export async function pickFolder(): Promise<SampleRoot | null> {
  const picker = (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
  if (!picker) return null;
  let handle: DirHandle;
  try {
    handle = await picker({ mode: "read", id: "ohmydaw-samples" });
  } catch {
    return null;
  }
  const id = crypto.randomUUID();
  await runIn("folders", "readwrite", (s) => s.put({ id, name: handle.name, handle, added: Date.now() } satisfies Stored, id));
  handles.set(id, handle);
  return { id, name: handle.name, kind: "handle" };
}

/** Een map uit een gewoon bestandsvenster (input met webkitdirectory). */
export function addFileList(files: File[]): SampleRoot | null {
  const audio = files.filter((f) => AUDIO_EXT.test(f.name));
  if (!files.length) return null;
  const first = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
  const name = first.split("/")[0] || "Samples";
  const id = crypto.randomUUID();
  lists.set(id, { name, files: audio });
  return { id, name, kind: "list" };
}

export async function removeRoot(id: string): Promise<void> {
  const abs = disks.get(id);
  if (abs) {
    disks.delete(id);
    await call("samples_forget", { path: abs }).catch(() => {});
  }
  lists.delete(id);
  handles.delete(id);
  index.delete(id);
  await runIn("folders", "readwrite", (s) => s.delete(id)).catch(() => {});
}

/** "Show in Finder/Explorer": alleen een map van schijf (de app). */
export const canReveal = (id: string) => disks.has(id);
export async function revealRoot(id: string): Promise<void> {
  const abs = disks.get(id);
  if (abs) await call("samples_reveal", { path: abs }).catch(() => {});
}

// Weghalen met Undo (Jasper, 5-12-2026: "per ongeluk kwijt"): eerst alleen verborgen, pas na
// de melding echt vergeten. Wat nog wacht staat in localStorage, zodat het na sluiten van de
// app bij de volgende keer alsnog gebeurt.
const PENDING = "ohmydaw-sample-roots-removed";
export function pendingRemovals(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(PENDING) ?? "[]");
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function setPending(l: string[]) {
  try {
    localStorage.setItem(PENDING, JSON.stringify(l));
  } catch {
    // geldt dan alleen nu
  }
}
export function hideRoot(id: string) {
  setPending([...pendingRemovals().filter((x) => x !== id), id]);
}
export function unhideRoot(id: string) {
  setPending(pendingRemovals().filter((x) => x !== id));
}
/** Wat verborgen is echt vergeten (na de melding, of bij de volgende start). */
export async function finishRemovals(only?: string): Promise<void> {
  const list = pendingRemovals();
  for (const id of list) if (!only || id === only) await removeRoot(id);
  setPending(only ? list.filter((x) => x !== only) : []);
}

/** Mag de browser in deze map kijken? Na herladen is het antwoord vaak "prompt". */
export async function access(id: string, ask = false): Promise<PermState> {
  if (disks.has(id)) return "granted";
  const h = handles.get(id);
  if (!h) return lists.has(id) ? "granted" : "denied";
  try {
    const now = (await h.queryPermission?.({ mode: "read" })) ?? "granted";
    if (now === "granted" || !ask) return now;
    return (await h.requestPermission?.({ mode: "read" })) ?? "denied";
  } catch {
    return "denied";
  }
}

// ---------------------------------------------------------------- bladeren

const sortNodes = (a: SampleNode, b: SampleNode) =>
  a.kind !== b.kind ? (a.kind === "dir" ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

/** Het pad binnen een bron, zonder de bron zelf. */
function inner(path: string): { root: string; parts: string[] } {
  const [root, ...parts] = path.split("/");
  return { root, parts: parts.filter(Boolean) };
}

async function dirAt(root: DirHandle, parts: string[]): Promise<DirHandle | null> {
  let d: DirHandle = root;
  try {
    for (const p of parts) d = await d.getDirectoryHandle(p);
  } catch {
    return null;
  }
  return d;
}

/** Wat er in een map staat: mappen en geluidsbestanden, andere bestanden niet. */
export async function children(path: string): Promise<SampleNode[]> {
  const { root, parts } = inner(path);
  const list = lists.get(root);
  if (list) {
    const depth = parts.length + 1;
    const out = new Map<string, SampleNode>();
    for (const f of list.files) {
      const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath ?? f.name).split("/");
      // rel[0] is de gekozen map zelf.
      if (rel.length <= depth || parts.some((p, i) => rel[i + 1] !== p)) continue;
      const name = rel[depth];
      const isFile = rel.length === depth + 1;
      out.set(name, { kind: isFile ? "file" : "dir", name, path: `${path}/${name}` });
    }
    return [...out.values()].sort(sortNodes);
  }
  const abs = diskPath(root, parts);
  if (abs) {
    const list = await call<{ name: string; dir: boolean }[]>("samples_list", { dir: abs }).catch(() => []);
    return list.map((e) => ({ kind: e.dir ? ("dir" as const) : ("file" as const), name: e.name, path: `${path}/${e.name}` })).sort(sortNodes);
  }
  const h = handles.get(root);
  if (!h) return [];
  const dir = await dirAt(h, parts);
  if (!dir) return [];
  const out: SampleNode[] = [];
  for await (const e of dir.values()) {
    if (e.name.startsWith(".")) continue;
    if (e.kind === "directory") out.push({ kind: "dir", name: e.name, path: `${path}/${e.name}` });
    else if (AUDIO_EXT.test(e.name)) out.push({ kind: "file", name: e.name, path: `${path}/${e.name}` });
  }
  return out.sort(sortNodes);
}

/** Het bestand achter een pad, om te beluisteren of in een project te zetten. */
export async function fileAt(path: string): Promise<File | null> {
  const { root, parts } = inner(path);
  const list = lists.get(root);
  if (list) {
    const want = parts.join("/");
    return list.files.find((f) => ((f as File & { webkitRelativePath?: string }).webkitRelativePath ?? "").split("/").slice(1).join("/") === want) ?? null;
  }
  const abs = diskPath(root, parts);
  if (abs) {
    try {
      const buf = await call<ArrayBuffer>("samples_read", { path: abs });
      const name = parts[parts.length - 1] ?? "sample";
      return new File([buf], name, { type: mimeOf(name) });
    } catch {
      return null;
    }
  }
  const h = handles.get(root);
  if (!h) return null;
  const dir = await dirAt(h, parts.slice(0, -1));
  if (!dir) return null;
  try {
    return await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
  } catch {
    return null;
  }
}

const MIME: Record<string, string> = { wav: "audio/wav", wave: "audio/wav", aif: "audio/aiff", aiff: "audio/aiff", mp3: "audio/mpeg", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", caf: "audio/x-caf", mid: "audio/midi", midi: "audio/midi" };
const mimeOf = (name: string) => MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

// ---------------------------------------------------------------- zoeken

/** Per bron een lijst van alle geluidsbestanden, eenmaal opgebouwd en dan onthouden. */
const index = new Map<string, Promise<SampleNode[]>>();
const MAX_FILES = 50000;

function buildIndex(root: string, onCount?: (n: number) => void): Promise<SampleNode[]> {
  let pending = index.get(root);
  if (!pending) {
    pending = (async () => {
      const out: SampleNode[] = [];
      const queue = [root];
      while (queue.length && out.length < MAX_FILES) {
        const path = queue.shift()!;
        for (const n of await children(path)) {
          if (n.kind === "dir") queue.push(n.path);
          else out.push(n);
        }
        onCount?.(out.length);
      }
      return out;
    })();
    pending.catch(() => index.delete(root));
    index.set(root, pending);
  }
  return pending;
}

/** Zoeken op naam over alle bronnen waar we in mogen kijken. Alle woorden moeten erin staan. */
export async function search(roots: string[], query: string, onCount?: (n: number) => void): Promise<SampleNode[]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  let seen = 0;
  const all = await Promise.all(roots.map((r) => buildIndex(r, (n) => onCount?.((seen = Math.max(seen, n))))));
  return all
    .flat()
    .filter((n) => {
      const hay = n.path.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .slice(0, 500);
}

/** Na het toevoegen of weghalen van bestanden: opnieuw zoeken vanaf schijf. */
export function forgetIndex(root?: string) {
  if (root) index.delete(root);
  else index.clear();
}

// ---------------------------------------------------------------- slepen naar een spoor

/** Het datatype waarmee een sample van de browser naar een spoor gesleept wordt. */
export const SAMPLE_DRAG = "application/x-ohmydaw-sample";
