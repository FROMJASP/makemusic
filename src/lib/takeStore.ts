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
/** Alle vakken in deze opslag. Versie 2 voegt projecten zonder account en de samplemappen toe. */
export const STORES = ["takes", "projects", "takemeta", "folders"] as const;
export type StoreName = (typeof STORES)[number];

let open: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!open) {
    open = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 2);
      req.onupgradeneeded = () => {
        for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
      };
      req.onsuccess = () => {
        // Een nieuwere versie in een ander tabblad mag de opslag ombouwen.
        req.result.onversionchange = () => {
          req.result.close();
          open = null;
        };
        resolve(req.result);
      };
      req.onerror = () => {
        open = null;
        reject(req.error);
      };
    });
  }
  return open;
}

/** Eén handeling op een vak van de opslag. */
export function runIn<T>(store: StoreName, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (conn) =>
      new Promise<T>((resolve, reject) => {
        const tx = conn.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return runIn(STORE, mode, fn);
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

/**
 * Een andere plek voor het geluid van het open project: een projectmap op schijf
 * (src/lib/folderProject.ts). Takes die daar horen, komen daarvandaan; de rest
 * uit de browseropslag.
 */
export interface AudioSource {
  owns(id: string): boolean;
  get(id: string): Promise<Blob | null>;
  has(id: string): Promise<boolean>;
  /** Waar het bestand staat, zodat de motor het zelf van schijf kan laden. */
  location?(id: string): { dir: string; rel: string } | null;
}
let source: AudioSource | null = null;
export function setAudioSource(s: AudioSource | null) {
  source = s;
}

/** De plek op schijf van een take uit een projectmap, of null. */
export function audioLocation(id: string): { dir: string; rel: string } | null {
  return source?.owns(id) && source.location ? source.location(id) : null;
}

/** Of het geluid van deze take er is, zonder het hele bestand te lezen als dat niet hoeft. */
export async function hasTake(id: string): Promise<boolean> {
  if (source?.owns(id)) return source.has(id);
  return (await getTake(id)) !== null;
}

export async function getTake(id: string): Promise<Blob | null> {
  if (source?.owns(id)) return source.get(id);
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
