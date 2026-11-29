"use client";

// De samplebibliotheek: mappen op deze computer waar je samples staan, ook
// cloudmappen die Dropbox, Google Drive, iCloud of OneDrive op je schijf
// synchroniseert. Ze horen bij deze computer, niet bij een project: een project
// krijgt pas een kopie als je een sample erin zet (zie importFiles in de studio).
//
// Twee bronnen, met dezelfde vorm naar buiten:
// - "handle": een map via de File System Access API (Chrome, Edge). De browser
//   onthoudt hem; na herladen vraagt hij eenmalig opnieuw om toestemming.
// - "list": een map gekozen met een gewoon bestandsvenster (Safari, Firefox,
//   het Mac-venster van de app). Die geldt alleen tot je de pagina sluit.
// De desktop-app kan hier later een derde bron naast zetten met echte schijftoegang.

import { runIn } from "@/lib/takeStore";

export const AUDIO_EXT = /\.(wav|wave|aiff?|mp3|flac|ogg|oga|opus|m4a|aac|caf)$/i;

export interface SampleNode {
  kind: "dir" | "file";
  name: string;
  /** Uniek in de bibliotheek: bron plus pad. */
  path: string;
}

export interface SampleRoot {
  id: string;
  name: string;
  kind: "handle" | "list";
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
  lists.delete(id);
  handles.delete(id);
  index.delete(id);
  await runIn("folders", "readwrite", (s) => s.delete(id)).catch(() => {});
}

/** Mag de browser in deze map kijken? Na herladen is het antwoord vaak "prompt". */
export async function access(id: string, ask = false): Promise<PermState> {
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
