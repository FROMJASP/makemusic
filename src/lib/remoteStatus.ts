// De stand van Remote (docs/remote.md) voor de knop in de balk (5-12-2026): één bron voor de knop en zijn paneel.
// Vraagt remote_get bij het begin en bij elk remote://devices-event, verder elke 15 s. Alleen in de app.

export interface RemoteDevice {
  id: string;
  name: string;
  created: number;
  seen: number;
  online: boolean;
}

export interface RemoteInfo {
  enabled: boolean;
  running: boolean;
  port: number;
  urls: string[];
  error: string | null;
  pairing: { code: string; until: number; url: string; qr: string | null } | null;
  devices: RemoteDevice[];
}

export async function remoteCall(cmd: string, args?: Record<string, unknown>): Promise<RemoteInfo | null> {
  const { invoke } = await import("@tauri-apps/api/core");
  const r = await invoke<RemoteInfo>(cmd, args).catch(() => null);
  if (r) put(r);
  return r;
}

let info: RemoteInfo | null = null;
const subs = new Set<(i: RemoteInfo | null) => void>();
let stop: (() => void) | null = null;

function put(r: RemoteInfo) {
  // Een antwoord zonder koppelcode houdt de code die er stond zolang die geldt (het event zegt alleen "apparaten").
  const keep = !r.pairing && info?.pairing && r.running && info.pairing.until > Date.now() ? info.pairing : null;
  info = keep ? { ...r, pairing: keep } : r;
  for (const f of subs) f(info);
}

export function remoteNow(): RemoteInfo | null {
  return info;
}

export function watchRemote(f: (i: RemoteInfo | null) => void): () => void {
  subs.add(f);
  f(info);
  if (!stop) {
    let alive = true;
    void remoteCall("remote_get");
    const id = setInterval(() => void remoteCall("remote_get"), 15000);
    let un: (() => void) | null = null;
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen("remote://devices", () => void remoteCall("remote_get")))
      .then((u) => (alive ? (un = u) : u()))
      .catch(() => {});
    stop = () => {
      alive = false;
      clearInterval(id);
      un?.();
      stop = null;
    };
  }
  return () => {
    subs.delete(f);
    if (!subs.size) stop?.();
  };
}

/** Hoeveel apparaten nu verbonden zijn. */
export function onlineCount(i: RemoteInfo | null): number {
  return i?.devices.filter((d) => d.online).length ?? 0;
}

// Setup > Remote doet hetzelfde als de knop in de balk, zolang die er is.
let opener: (() => void) | null = null;
export function setRemoteOpener(f: (() => void) | null) {
  opener = f;
}
/** Opent het paneel onder de knop; false als er geen knop is (dan het venster van Setup). */
export function openRemotePanel(): boolean {
  if (!opener) return false;
  opener();
  return true;
}
