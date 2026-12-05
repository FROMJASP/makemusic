"use client";

// Favorieten van de browser (collectionClean.ts): per computer in localStorage en, met
// een account, in users.prefs.collections. Zelfde weg als de effectpresets: elke wijziging
// gaat na 800 ms naar de server, die samenvoegt; bij openen één keer ophalen.

import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { notePrefsResponse, prefsAllowed } from "./prefsAccount";
import { cleanCollSync, DEFAULT_LABELS, mergeColl, renameLabel, toggleLabel, type CollItem, type CollSync } from "./collectionClean";

export type { CollItem, CollLabel, CollSync } from "./collectionClean";

const KEY = "ohmydaw-collections";
const listeners = new Set<() => void>();
let snap: CollSync | null = null;

function read(): CollSync {
  if (snap) return snap;
  try {
    snap = cleanCollSync(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
  } catch {
    snap = { labels: DEFAULT_LABELS.map((l) => ({ ...l })), items: [] };
  }
  return snap;
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
function write(next: CollSync, opts: { fromServer?: boolean } = {}) {
  snap = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // geldt dan alleen nu
  }
  listeners.forEach((l) => l());
  if (!opts.fromServer) {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void push(), 800);
  }
}

async function push() {
  if (!prefsAllowed()) return;
  try {
    const r = notePrefsResponse(await api("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ collections: read() }) }));
    if (!r.ok) return;
    const j = (await r.json()) as { collections?: unknown };
    if (j.collections) adopt(cleanCollSync(j.collections));
  } catch {}
}

function adopt(server: CollSync) {
  const here = read();
  const merged = mergeColl(here, server);
  if (JSON.stringify(merged) !== JSON.stringify(here)) write(merged, { fromServer: true });
}

let pulled = false;
/** Met een account: de favorieten van de server erbij en die van hier erheen. Eén keer per pagina. */
export async function pullCollections(): Promise<void> {
  if (pulled || !prefsAllowed()) return;
  pulled = true;
  try {
    const r = notePrefsResponse(await api("/api/prefs"));
    if (!r.ok) return;
    const j = (await r.json()) as { collections?: unknown };
    const server = cleanCollSync(j.collections);
    adopt(server);
    if (JSON.stringify(mergeColl(server, read())) !== JSON.stringify(server)) void push();
  } catch {}
}

const EMPTY: CollSync = { labels: DEFAULT_LABELS, items: [] };
export function useCollections(): CollSync {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    read,
    () => EMPTY,
  );
}

/** Label `label` (1 tot 7) aan of uit; 0 haalt alle labels weg. */
export function toggleCollection(item: Omit<CollItem, "labels" | "t">, label: number) {
  write(toggleLabel(read(), item, label, Date.now()));
}

export function renameCollection(id: number, name: string) {
  write(renameLabel(read(), id, name, Date.now()));
}

/** De labels van een ding (sleutel van de browserrij). */
export function labelsOf(s: CollSync, key: string): number[] {
  return s.items.find((i) => i.key === key)?.labels ?? [];
}
