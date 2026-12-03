// De tablet als extra venster (docs/tablet.md, 3-12-2026). Een tablet draait hetzelfde
// Edit-venster als een tweede venster van de app (windowSync.ts, RemoteEdit.tsx): het
// project, de patches, undo en opslaan blijven in het hoofdvenster. Alleen het kanaal is
// anders: in plaats van Tauri-events of een BroadcastChannel gaan de berichten van
// `ohmydaw-win` en `ohmydaw-mix` als `{ t: "link", e, m }` over de WebSocket van Remote
// (docs/remote.md). Aan de kant van de app zet `hostBridge` ze om in gewone events.

import type { Take } from "@/db/schema";
import { setAudioElsewhere } from "./audioElsewhere";
import { hasEngine } from "./engine";
import { setLinkTransport, type LinkTransport } from "./mixLink";
import { rangePeaks } from "./wavePeaks";

/** De kanalen die over de lijn gaan (zonder voorvoegsel `ohmydaw-`). */
export const LINK_EVENTS = ["win", "mix"] as const;
export type LinkEvent = (typeof LINK_EVENTS)[number];
/** `peaks`: de tablet vraagt een golfvorm (q), de app antwoordt (a) alleen aan die tablet. */
export type PeaksAsk = { req: number; take: Take; from: number; to: number; n: number };
export type PeaksAnswer = { req: number; lanes: string[] };
export type LinkMsg = { t: "link"; e: LinkEvent; m: unknown } | { t: "link"; e: "peaks"; q?: PeaksAsk; a?: PeaksAnswer };

/** Golfvormen over de lijn: 16 bits per waarde (tot -96 dB), base64. */
function packLane(l: Float32Array): string {
  const u = new Uint16Array(l.length);
  for (let i = 0; i < l.length; i++) u[i] = Math.round(Math.max(0, Math.min(1, l[i])) * 65535);
  let bin = "";
  const b = new Uint8Array(u.buffer);
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}
function unpackLane(s: string): Float32Array {
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const u = new Uint16Array(b.buffer, 0, b.length >> 1);
  return Float32Array.from(u, (v) => v / 65535);
}
const isPeaks = (x: unknown): x is Extract<LinkMsg, { e: "peaks" }> =>
  typeof x === "object" && x !== null && (x as LinkMsg).t === "link" && (x as LinkMsg).e === "peaks";

/** Het label van een tablet als venster: `tab-<apparaat>`. */
export const TAB_PREFIX = "tab-";
export const isDeviceWin = (win: string) => win.startsWith(TAB_PREFIX);

const isLink = (x: unknown): x is Extract<LinkMsg, { e: LinkEvent }> =>
  typeof x === "object" && x !== null && (x as LinkMsg).t === "link" && LINK_EVENTS.includes((x as LinkMsg).e as LinkEvent);

// ---------------------------------------------------------------- op de tablet

/**
 * Op de tablet: alle vensterkanalen over deze WebSocket. `onGone` als de app het venster
 * sluit (project dicht) of drie keer niets meer zegt: de pagina toont dan opnieuw verbinden.
 */
export function deviceLink(send: (msg: LinkMsg) => void, onGone: () => void): { feed(msg: unknown): boolean; stop(): void } {
  const subs = new Map<string, Set<(m: unknown) => void>>();
  const t: LinkTransport = {
    send: (event, m) => send({ t: "link", e: event.replace(/^ohmydaw-/, "") as LinkEvent, m }),
    listen: (event, f) => {
      let s = subs.get(event);
      if (!s) subs.set(event, (s = new Set()));
      s.add(f);
      return () => void s.delete(f);
    },
    closeWindow: onGone,
  };
  setLinkTransport(t);
  // Het geluid staat bij de app: golfvormen vragen we daar.
  let req = 0;
  const waiting = new Map<number, (l: Float32Array[]) => void>();
  setAudioElsewhere(
    (take, from, to, n) =>
      new Promise((resolve) => {
        const id = ++req;
        waiting.set(id, resolve);
        send({ t: "link", e: "peaks", q: { req: id, take, from, to, n } });
        // Geen antwoord (oude app, verbinding weg): een lege golfvorm.
        setTimeout(() => waiting.delete(id) && resolve([]), 8000);
      }),
  );
  return {
    feed: (msg) => {
      if (isPeaks(msg)) {
        const a = msg.a;
        if (a) {
          waiting.get(a.req)?.(a.lanes.map(unpackLane));
          waiting.delete(a.req);
        }
        return true;
      }
      if (!isLink(msg)) return false;
      subs.get(`ohmydaw-${msg.e}`)?.forEach((f) => f(msg.m));
      return true;
    },
    stop: () => {
      setLinkTransport(null);
      setAudioElsewhere(null);
    },
  };
}

// ---------------------------------------------------------------- in de app

/**
 * In het hoofdvenster van de app (RemoteHost): wat een apparaat stuurt wordt een gewoon
 * vensterbericht, en elk vensterbericht van de app gaat naar de apparaten die meedoen.
 * Een apparaat doet mee zolang het iets stuurt (een extra venster pingt elke seconde).
 */
export function hostBridge(send: (msg: LinkMsg, to?: string) => void): { fromDevice(from: string, msg: unknown): boolean; close(): void } {
  const seen = new Map<string, number>();
  const active = () => {
    const now = Date.now();
    for (const [id, at] of seen) if (now - at > 5000) seen.delete(id);
    return seen.size > 0;
  };
  const stops: (() => void)[] = [];
  let emit: (e: LinkEvent, from: string, m: unknown) => void = () => {};

  if (hasEngine()) {
    const ready = import("@tauri-apps/api/event").then(async ({ listen, emit: tauriEmit }) => {
      for (const e of LINK_EVENTS) {
        const un = await listen<{ from: string; msg: unknown }>(`ohmydaw-${e}`, (ev) => {
          // Wat van een apparaat kwam niet terug over de lijn.
          if (ev.payload.from.startsWith("dev:") || !active()) return;
          send({ t: "link", e, m: ev.payload.msg });
        });
        stops.push(un);
      }
      return tauriEmit;
    });
    emit = (e, from, m) => void ready.then((em) => em(`ohmydaw-${e}`, { from, msg: m })).catch(() => {});
  } else {
    // Om te testen in de browser: de vensters praten via een BroadcastChannel.
    const chans = new Map<LinkEvent, BroadcastChannel>();
    for (const e of LINK_EVENTS) {
      const ch = new BroadcastChannel(`ohmydaw-${e}`);
      ch.onmessage = (ev) => active() && send({ t: "link", e, m: ev.data });
      chans.set(e, ch);
      stops.push(() => ch.close());
    }
    emit = (e, _from, m) => chans.get(e)?.postMessage(m);
  }

  return {
    fromDevice: (from, msg) => {
      if (isPeaks(msg)) {
        const q = msg.q;
        if (q && q.take?.id && q.n > 0 && q.n <= 20000) {
          void rangePeaks(q.take, q.from, q.to, q.n)
            .then((lanes) => send({ t: "link", e: "peaks", a: { req: q.req, lanes: lanes.map(packLane) } }, from))
            .catch(() => send({ t: "link", e: "peaks", a: { req: q.req, lanes: [] } }, from));
        }
        return true;
      }
      if (!isLink(msg)) return false;
      seen.set(from, Date.now());
      emit(msg.e, `dev:${from}`, msg.m);
      return true;
    },
    close: () => {
      stops.forEach((f) => f());
    },
  };
}
