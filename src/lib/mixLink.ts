// Het Mix-venster in een eigen venster (voor een tweede scherm). Het hoofdvenster
// blijft de baas over het project: het stuurt de stand van de stroken en de
// meters, het losse venster stuurt terug wat je doet. In de app via Tauri-events
// (die bereiken elk venster), in de browser via een BroadcastChannel.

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
  /** Een insertmenu vragen (add: een effect erbij; fx: het menu van een effect) en een regel kiezen. */
  | { kind: "menu"; id: string; which: "add" | "fx" | "track" | "inst" | "out"; fx?: string; req: number }
  | { kind: "pick"; id: string; which: "add" | "fx" | "track" | "inst" | "out"; fx?: string; index: number }
  /** Een effect bijwerken (null: weghalen) vanuit het effectvenster in het losse venster. */
  | { kind: "fxSet"; id: string; fx: string; effect: import("./effects").Effect | null };

export type MixMsg =
  | { t: "hello"; song: string }
  /** Elke seconde vanuit het losse venster: zolang dit komt, staat het open. */
  | { t: "ping"; song: string }
  | { t: "bye"; song: string }
  /** Vanuit het hoofdvenster: het losse venster gaat dicht (de Mix komt terug). */
  | { t: "close"; song: string }
  | { t: "state"; song: string; title: string; strips: RemoteStrip[]; recording: boolean }
  | { t: "meters"; song: string; m: Record<string, number[]>; at?: [number, boolean] }
  | { t: "action"; song: string; a: MixAction }
  /** Het antwoord op een menuvraag: de regels, in dezelfde volgorde als hier. */
  | { t: "menu"; song: string; req: number; items: RemoteItem[] };

const EVENT = "ohmydaw-mix";
const me = Math.random().toString(36).slice(2);

export interface MixLink {
  send(msg: MixMsg): void;
  /** Sturen en wachten tot het weg is (voor het afscheid vlak voor het sluiten). */
  sendNow(msg: MixMsg): Promise<void>;
  close(): void;
}

/** Luisteren en sturen; berichten van dit venster zelf komen niet terug. */
export function openMixLink(onMsg: (msg: MixMsg) => void): MixLink {
  return openLink<MixMsg>(EVENT, onMsg);
}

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

/** Het losse venster openen (of naar voren halen). */
export async function openMixWindow(song: string, title: string): Promise<void> {
  const url = `${window.location.origin}/studio/mixer?song=${encodeURIComponent(song)}`;
  if (!hasEngine()) {
    window.open(url, `ohmydaw-mix-${song}`, "popup,width=1180,height=720");
    return;
  }
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const existing = await WebviewWindow.getByLabel("mix");
  if (existing) {
    await existing.setFocus();
    return;
  }
  const w = new WebviewWindow("mix", { url, title, width: 1180, height: 720, minWidth: 480, minHeight: 360, acceptFirstMouse: true });
  await new Promise<void>((resolve, reject) => {
    void w.once("tauri://created", () => resolve());
    void w.once("tauri://error", (e) => reject(new Error(String(e.payload))));
  });
}
