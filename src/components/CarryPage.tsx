"use client";

// De kant van het oude adres (https://ohmydaw.com) bij de verhuizing naar het
// eigen scherm van de app: stuurt localStorage, een token en IndexedDB
// `makemusic` naar het hoofdvenster, één bericht tegelijk (zie src/lib/carry.ts).
// In een gewone browser doet deze pagina niets.

import { useEffect } from "react";
import { hasEngine } from "@/lib/engine";
import { blobToBase64, CARRY_ACK, CARRY_CHUNK, CARRY_EVENT, CARRY_SKIP, CARRY_STORES, type CarryItem } from "@/lib/carry";

/** De sleutels van een vak, of niets als de opslag of het vak er niet is. */
function keysOf(db: IDBDatabase, store: string): Promise<IDBValidKey[]> {
  if (!db.objectStoreNames.contains(store)) return Promise.resolve([]);
  return new Promise((resolve) => {
    const req = db.transaction(store, "readonly").objectStore(store).getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve([]);
  });
}

function valueOf(db: IDBDatabase, store: string, key: IDBValidKey): Promise<unknown> {
  return new Promise((resolve) => {
    const req = db.transaction(store, "readonly").objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(undefined);
  });
}

/** De oude opslag openen zonder hem aan te maken of om te bouwen. */
function openOld(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const req = indexedDB.open("makemusic");
    req.onupgradeneeded = () => {
      // Bestond niet: niets mee te nemen.
      req.transaction?.abort();
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function send(): Promise<void> {
  const { listen, emitTo } = await import("@tauri-apps/api/event");
  let wake: () => void = () => {};
  const un = await listen(CARRY_ACK, () => wake());
  const post = (m: CarryItem) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 30_000);
      wake = () => {
        clearTimeout(t);
        resolve();
      };
      void emitTo("main", CARRY_EVENT, m);
    });

  const entries: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && !CARRY_SKIP.has(k)) entries.push([k, localStorage.getItem(k) ?? ""]);
  }
  await post({ kind: "ls", entries });

  const tok = (await fetch("/api/auth/token", { method: "POST" })
    .then((r) => r.json())
    .catch(() => ({ token: null }))) as { token: string | null };
  if (tok.token) await post({ kind: "token", token: tok.token });

  const db = await openOld();
  if (db) {
    for (const store of CARRY_STORES) {
      for (const key of await keysOf(db, store)) {
        if (typeof key !== "string") continue;
        const v = await valueOf(db, store, key);
        if (v === undefined) continue;
        if (v instanceof Blob) {
          for (let at = 0; at < v.size; at += CARRY_CHUNK) await post({ kind: "chunk", data: await blobToBase64(v.slice(at, at + CARRY_CHUNK)) });
          await post({ kind: "idb", store, key, blob: { type: v.type } });
        } else {
          await post({ kind: "idb", store, key, value: v });
        }
      }
    }
    db.close();
  }
  un();
  await emitTo("main", CARRY_EVENT, { kind: "done" } satisfies CarryItem);
}

export function CarryPage() {
  useEffect(() => {
    if (hasEngine()) void send();
  }, []);
  return null;
}
