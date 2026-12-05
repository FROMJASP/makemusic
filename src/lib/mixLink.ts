// Het kanaal tussen de vensters van een project (`openLink`, gebruikt door winLink.ts) en de stroken en
// handelingen die telefoon, tablet en MIDI-bediening met het hoofdvenster delen (`RemoteStrip`, `MixAction`).
// Het oude losse Mix-venster dat hier begon (/studio/mixer, RemoteMix) is sinds 0.207.0 weg: New Mix window
// is het volledige volgvenster. In de app via Tauri-events (die bereiken elk venster), in de browser via een
// BroadcastChannel.

import { hasEngine } from "./engine";

export interface RemoteStrip {
  id: string;
  /** Automation: de modus en de lijnen van dit spoor (of de master), zodat de knoppen hier meebewegen. */
  autoMode?: import("./automation").AutoMode;
  lanes?: import("./automation").Automation | null;
  /** Alleen tonen: de lijnen met modulatoren en VCA's erin (setModLanes), en wat de VCA's bij het volume optellen. */
  shown?: import("./automation").Automation;
  vca?: readonly import("./automation").AutoPoint[] | number;
  name: string;
  color: string;
  db: number;
  pan: number | null;
  kind: "click" | "chords" | "track" | "group" | "master";
  output: string;
  /** Cue-mixen: het uitgangsvak kiest de master of een uitgangspaar (menu `out`). */
  outputs?: boolean;
  input?: string;
  /** De effecten met hun instellingen, zodat het losse venster zelf een effectvenster kan tonen. */
  inserts?: import("./effects").Effect[];
  armed?: boolean;
  monitoring?: boolean;
  muted: boolean;
  soloed: boolean;
  phase?: boolean;
  /** De sends van de strook, waar hij heen mag sturen, en of hij een aux is. */
  sends?: import("@/components/studio/sendMenu").SendView[];
  targets?: { id: string; name: string }[];
  aux?: boolean;
  /** Bevroren (freeze): dan opent een klik op de inserts het menu van de strook. */
  frozen?: "frozen" | "stale";
  /** Het instrument (eerste vak van de strook); `opens`: een klik opent zijn venster, anders het menu. */
  instrument?: { name: string; auto?: boolean; opens?: boolean };
}

/** Een menuregel zoals het hoofdvenster hem bouwt, zonder de handeling (die blijft daar). */
export interface RemoteItem {
  kind?: "item" | "sep" | "title";
  label?: string;
  hint?: string;
  checked?: boolean;
  disabled?: boolean;
}

export type MixAction =
  /** Een knop aangeraakt, verzet of losgelaten (automation schrijven); id is `<spoor>|<parameter>`. */
  | { kind: "touch"; id: string; phase: "start" | "move" | "end"; value: number }
  /** De automation-modus van een strook kiezen. */
  | { kind: "autoMode"; id: string; mode: import("./automation").AutoMode }
  | { kind: "db" | "pan"; id: string; value: number }
  | { kind: "rename"; id: string; value: string }
  | { kind: "mute" | "solo" | "arm" | "monitor" | "phase"; id: string }
  | { kind: "openInsert"; id: string; value: string }
  /** Klik op het instrument: zijn venster openen (plug-in of drumsequencer). */
  | { kind: "instrument"; id: string }
  | { kind: "send"; id: string; op: import("@/components/studio/sendMenu").SendOp }
  | { kind: "cmd"; cmd: string }
  /** Een effect bijwerken (null: weghalen), bijvoorbeeld een knop via MIDI-bediening. */
  | { kind: "fxSet"; id: string; fx: string; effect: import("./effects").Effect | null };

const me = Math.random().toString(36).slice(2);

/** Een ander kanaal voor alle vensterberichten: de tablet zet hier de WebSocket van Remote (remoteLink.ts). */
export interface LinkTransport {
  send(event: string, msg: unknown): void;
  listen(event: string, f: (msg: unknown) => void): () => void;
  /** Het hoofdvenster sluit dit venster (op de tablet: opnieuw verbinden). */
  closeWindow?(): void;
}
let transport: LinkTransport | null = null;
export function setLinkTransport(t: LinkTransport | null) {
  transport = t;
}
export const linkTransport = () => transport;

/** Een kanaal tussen de vensters van de app (Tauri-events) of de browser (BroadcastChannel). */
export function openLink<T>(event: string, onMsg: (msg: T) => void): { send(msg: T): void; sendNow(msg: T): Promise<void>; close(): void } {
  let closed = false;
  const tr = transport;
  if (tr) {
    const off = tr.listen(event, (m) => !closed && onMsg(m as T));
    return {
      send: (msg) => tr.send(event, msg),
      sendNow: async (msg) => tr.send(event, msg),
      close: () => {
        closed = true;
        off();
      },
    };
  }
  if (hasEngine()) {
    let unlisten: (() => void) | null = null;
    const ready = import("@tauri-apps/api/event").then(async ({ listen, emit }) => {
      const u = await listen<{ from: string; msg: T }>(event, (e) => {
        if (e.payload.from !== me) onMsg(e.payload.msg);
      });
      if (closed) u();
      else unlisten = u;
      return emit;
    });
    return {
      send: (msg) => void ready.then((emit) => emit(event, { from: me, msg })).catch(() => {}),
      sendNow: (msg) => ready.then((emit) => emit(event, { from: me, msg })).catch(() => {}),
      close: () => {
        closed = true;
        unlisten?.();
      },
    };
  }
  const ch = new BroadcastChannel(event);
  ch.onmessage = (e) => onMsg(e.data as T);
  return {
    send: (msg) => ch.postMessage(msg),
    sendNow: async (msg) => ch.postMessage(msg),
    close: () => ch.close(),
  };
}
