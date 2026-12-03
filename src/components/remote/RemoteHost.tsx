"use client";

// De studio als baas van telefoon en tablet (docs/remote.md). Alleen in het
// hoofdvenster van de app (of, om te testen, met `ohmydaw-dev-remote` in
// localStorage). Leest de studio via controlHost() (dezelfde ingang als MIDI-
// bediening), stuurt `state`, `tx`, `cmds` en 25 keer per seconde het meterframe,
// en voert uit wat een apparaat terugstuurt.

import { useEffect } from "react";
import { controlHost } from "@/lib/controlHost";
import { hasEngine } from "@/lib/engine";
import { COMMANDS } from "@/lib/hotkeys";
import { STUDIO } from "@/i18n/studio";
import { packMeters, type DeviceMsg, type HostMsg } from "@/lib/remoteProto";
import type { RemoteStrip } from "@/lib/mixLink";
import { hostBridge } from "@/lib/remoteLink";

interface Pipe {
  text(msg: HostMsg, to?: string): void;
  bin(data: Uint8Array): void;
  close(): void;
}

/** In de app: Tauri. Om te testen: een WebSocket naar de losse server (`/host?key=`). */
async function openPipe(onMsg: (from: string, msg: DeviceMsg) => void, onDevices: () => void): Promise<Pipe | null> {
  const dev = typeof localStorage !== "undefined" ? localStorage.getItem("ohmydaw-dev-remote") : null;
  if (dev) {
    const [addr, key] = dev.split("|");
    let ws: WebSocket | null = null;
    let closed = false;
    const connect = () => {
      ws = new WebSocket(`ws://${addr}/host?key=${encodeURIComponent(key ?? "")}`);
      ws.binaryType = "arraybuffer";
      ws.onopen = () => onDevices();
      ws.onmessage = (e) => {
        if (typeof e.data !== "string") return;
        const env = JSON.parse(e.data) as { from: string; msg: DeviceMsg };
        onMsg(env.from, env.msg);
      };
      ws.onclose = () => !closed && setTimeout(connect, 1000);
    };
    connect();
    return {
      text: (msg, to) => ws?.readyState === 1 && ws.send(JSON.stringify({ to: to ?? null, msg })),
      bin: (data) => ws?.readyState === 1 && ws.send(data),
      close: () => {
        closed = true;
        ws?.close();
      },
    };
  }
  if (!hasEngine()) return null;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  if (getCurrentWindow().label !== "main") return null;
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const un1 = await listen<{ from: string; msg: DeviceMsg }>("remote://msg", (e) => onMsg(e.payload.from, e.payload.msg));
  const un2 = await listen("remote://devices", () => onDevices());
  return {
    // Een oude app kent de commando's niet: dan gebeurt er niets.
    text: (msg, to) => void invoke("remote_send", { text: JSON.stringify(msg), to: to ?? null }).catch(() => {}),
    bin: (data) => void invoke("remote_send_bin", data).catch(() => {}),
    close: () => {
      un1();
      un2();
    },
  };
}

/** Of er een apparaat verbonden is (dan pas meters sturen). */
async function anyoneOnline(): Promise<boolean> {
  if (localStorage.getItem("ohmydaw-dev-remote")) return true;
  const { invoke } = await import("@tauri-apps/api/core");
  const r = await invoke<{ running: boolean; devices: { online: boolean }[] }>("remote_get").catch(() => null);
  return !!r?.running && r.devices.some((d) => d.online);
}

export function RemoteHost() {
  useEffect(() => {
    let pipe: Pipe | null = null;
    // De tablet als extra venster (remoteLink.ts, docs/tablet.md).
    let bridge: ReturnType<typeof hostBridge> | null = null;
    let stopped = false;
    let online = false;
    let lastState = "";
    let lastStateAt = 0;
    let lastTx = "";
    let none = false;
    let rec: { from: number; tracks: string[] } | undefined;
    let order: string[] = [];
    const s = STUDIO.en;
    const cmds: HostMsg = { t: "cmds", list: COMMANDS.map((c) => ({ id: c.id, label: s.cmds[c.id] ?? c.id, group: c.group })) };

    const resend = () => {
      lastState = "";
      lastTx = "";
      none = false;
      pipe?.text(cmds);
    };
    const onDevices = () => {
      void anyoneOnline().then((v) => {
        online = v;
        resend();
      });
    };
    const onMsg = (_from: string, msg: DeviceMsg) => {
      if (bridge?.fromDevice(_from, msg)) return;
      const h = controlHost();
      if (!h) return;
      if (msg.t === "hello") resend();
      else if (msg.t === "locate" && Number.isFinite(msg.bar)) h.locate?.(msg.bar);
      else if (msg.t === "action" && msg.a && typeof msg.a === "object") h.act(msg.a);
    };

    const tick = () => {
      if (!pipe) return;
      const h = controlHost();
      const info = h?.remote?.();
      if (!h || !info) {
        if (!none) pipe.text({ t: "none" });
        none = true;
        lastState = "";
        lastTx = "";
        return;
      }
      none = false;
      const master = h.master();
      const strips: RemoteStrip[] = [...h.strips(), ...(master ? [master] : [])].map((x) => {
        const rest: RemoteStrip & { selected?: boolean } = { ...x };
        delete rest.lanes;
        return rest;
      });
      order = strips.map((x) => x.id);
      const state: HostMsg = { t: "state", v: 1, song: info.song, title: info.title, strips, markers: info.markers, tempo: h.tempo(), sig: info.sig };
      const sj = JSON.stringify(state);
      const now = performance.now();
      if (sj !== lastState && now - lastStateAt > 100) {
        lastState = sj;
        lastStateAt = now;
        pipe.text(state);
      }
      const t = h.transport();
      if (t.recording && !rec) rec = { from: info.sec, tracks: strips.filter((x) => x.armed).map((x) => x.name) };
      if (!t.recording) rec = undefined;
      const tx: HostMsg = { t: "tx", playing: t.playing, recording: t.recording, loop: t.loop, click: t.click, countIn: info.countIn, ...(rec ? { rec } : {}) };
      const tj = JSON.stringify(tx);
      if (tj !== lastTx) {
        lastTx = tj;
        pipe.text(tx);
      }
      if (online) {
        const m = h.meters?.() ?? {};
        pipe.bin(packMeters({ playing: t.playing, recording: t.recording, bar: info.at, sec: info.sec }, order.map((id) => m[id] ?? [0])));
      }
    };

    void openPipe(onMsg, onDevices).then((p) => {
      if (stopped) return p?.close();
      pipe = p;
      if (p) bridge = hostBridge((m, to) => p.text(m as unknown as HostMsg, to));
      if (p) onDevices();
    });
    const id = setInterval(tick, 40);
    return () => {
      stopped = true;
      clearInterval(id);
      bridge?.close();
      pipe?.close();
    };
  }, []);
  return null;
}
