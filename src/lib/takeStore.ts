"use client";

// Waar je opnames echt staan: in de browser van de computer waarop je speelde.
// Alleen de gegevens gaan naar de server, het geluid niet. Dat scheelt ons de
// opslag van andermans oefenmateriaal, en het is ook eerlijker: je opnames zijn
// van jou en hoeven nergens heen.
//
// De prijs is dat je opnames niet meeverhuizen naar een andere computer. Dat
// staat in het scherm, want anders is het een verrassing.

const DB = "makemusic";
const STORE = "takes";

let open: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!open) {
    open = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return open;
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (conn) =>
      new Promise<T>((resolve, reject) => {
        const tx = conn.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

/**
 * De browser vragen deze opslag niet weg te gooien als de schijf vol loopt.
 * Zonder dit mag hij je opnames opruimen wanneer het hem uitkomt.
 */
export async function keepStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

export function putTake(id: string, blob: Blob): Promise<unknown> {
  return run("readwrite", (store) => store.put(blob, id));
}

export async function getTake(id: string): Promise<Blob | null> {
  try {
    return (await run<Blob | undefined>("readonly", (store) => store.get(id))) ?? null;
  } catch {
    return null;
  }
}

export function removeTake(id: string): Promise<unknown> {
  return run("readwrite", (store) => store.delete(id));
}

export async function storedTakeIds(): Promise<string[]> {
  try {
    const keys = await run<IDBValidKey[]>("readonly", (store) => store.getAllKeys());
    return keys.map(String);
  } catch {
    return [];
  }
}

/** Hoeveel je opnames op deze computer in beslag nemen. */
export async function usedBytes(): Promise<number> {
  try {
    const blobs = await run<Blob[]>("readonly", (store) => store.getAll());
    return blobs.reduce((n, b) => n + b.size, 0);
  } catch {
    return 0;
  }
}

/** Alles van deze computer af. De gegevens op de server blijven staan. */
export async function clearTakes(): Promise<void> {
  await run("readwrite", (store) => store.clear());
}
