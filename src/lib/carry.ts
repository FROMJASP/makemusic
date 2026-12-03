// Verhuizen naar het eigen scherm van de app (0.32.0). Tot en met 0.31 kwam het
// scherm van https://ohmydaw.com; vanaf 0.32.0 uit de app zelf (tauri://localhost,
// op Windows http://tauri.localhost). Opslag in de browser hoort bij een adres,
// dus je instellingen (localStorage: indeling, sneltoetsen, motor, plug-ins,
// recente projecten) en je oude opnames en projecten in IndexedDB `makemusic`
// zouden achterblijven. Daarom opent de nieuwe app één keer een verborgen venster
// op ohmydaw.com/carry (src/app/carry), dat alles naar het hoofdvenster stuurt:
//
//   carry -> main  "carry:item"  { kind: "ls", entries }        localStorage
//   carry -> main  "carry:item"  { kind: "token", token }       ingelogd blijven
//   carry -> main  "carry:item"  { kind: "chunk", data }        een stuk geluid (base64)
//   carry -> main  "carry:item"  { kind: "idb", store, key, value | blob }
//   main  -> carry "carry:ack"                                   klaar, volgende
//   carry -> main  "carry:item"  { kind: "done" }
//
// Het hoofdvenster zet alleen wat het zelf nog niet heeft: wat je in de nieuwe
// versie al instelde wint. Het geluid gaat in stukken van 2 MB, één record
// tegelijk, zodat een lange opname de IPC niet verstopt.

export const CARRY_EVENT = "carry:item";
export const CARRY_ACK = "carry:ack";
export const CARRY_WINDOW = "carry";
/** In localStorage van het nieuwe adres: de verhuizing is gedaan. */
export const CARRY_DONE = "ohmydaw-carried";
/** De vakken die meegaan. `folders` niet: mappen van de browser gelden alleen daar. */
export const CARRY_STORES = ["projects", "takemeta", "takes"] as const;
export const CARRY_CHUNK = 2 * 1024 * 1024;

/** Sleutels die niet meegaan: horen bij het oude adres of bij deze verhuizing. */
export const CARRY_SKIP = new Set([CARRY_DONE, "ohmydaw-api-base", "ohmydaw-test-token"]);

export type CarryItem =
  | { kind: "ls"; entries: [string, string][] }
  | { kind: "token"; token: string }
  | { kind: "chunk"; data: string }
  | { kind: "idb"; store: string; key: string; value?: unknown; blob?: { type: string } }
  | { kind: "done" };

/** Een Blob als base64 (zonder data:-voorvoegsel). */
export function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

export function base64ToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
