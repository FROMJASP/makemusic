"use client";

// OhMyDAW op de tablet (docs/tablet.md, 3-12-2026): het Edit-venster en de mixer van het
// project dat in de app open staat, als extra venster van de app (RemoteEdit). Koppelen
// gaat via de telefoonpagina (/remote/, docs/remote.md); het token is hetzelfde.

import { useEffect, useState } from "react";
import { deviceLink, TAB_PREFIX, type LinkMsg } from "@/lib/remoteLink";
import { RemoteEdit } from "./RemoteEdit";
import "./touch.css";

const TOKEN = "ohmydaw-remote-token";

/** Koppelen gaat op de telefoonpagina; die stuurt daarna hierheen terug (`next=tablet`). */
function pairPage(): string {
  const q = new URLSearchParams(location.search).get("ws");
  return `/remote/?next=tablet${q ? `&ws=${encodeURIComponent(q)}` : ""}`;
}

function wsUrl(): string {
  const q = new URLSearchParams(location.search).get("ws");
  return `ws://${q || location.host}/ws`;
}

type Conn = "off" | "on" | "none";

export function Tablet() {
  const [conn, setConn] = useState<Conn>("off");
  const [song, setSong] = useState<string | null>(null);
  /** Telt op als de app het venster sloot: RemoteEdit begint dan opnieuw. */
  const [round, setRound] = useState(0);
  const [me, setMe] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN);
    if (!token) {
      // Eerst koppelen op de telefoonpagina; die stuurt daarna hierheen terug.
      location.replace(pairPage() + location.hash);
      return;
    }
    let dead = false;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const send = (m: LinkMsg) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
    const link = deviceLink(send, () => {
      setSong(null);
      setRound((r) => r + 1);
    });
    const open = () => {
      const w = new WebSocket(wsUrl());
      w.binaryType = "arraybuffer";
      ws = w;
      w.onopen = () => w.send(JSON.stringify({ t: "auth", token }));
      w.onmessage = (e) => {
        if (typeof e.data !== "string") return;
        const msg = JSON.parse(e.data) as { t: string; id?: string; song?: string };
        if (link.feed(msg)) return;
        if (msg.t === "ok") {
          setMe(msg.id ?? "tablet");
          setConn("on");
        } else if (msg.t === "state" && msg.song) {
          setConn("on");
          setSong((s) => s ?? msg.song!);
        } else if (msg.t === "none") {
          setConn("none");
          setSong(null);
        }
      };
      w.onclose = (e) => {
        if (dead) return;
        if (e.code === 4401) {
          localStorage.removeItem(TOKEN);
          location.replace(pairPage());
          return;
        }
        setConn("off");
        retry = setTimeout(open, 1500);
      };
    };
    open();
    const ping = setInterval(() => ws?.readyState === 1 && ws.send('{"t":"ping"}'), 10000);
    return () => {
      dead = true;
      if (retry) clearTimeout(retry);
      clearInterval(ping);
      link.stop();
      ws?.close();
    };
  }, []);

  // RemoteEdit leest het project en zijn label uit het adres.
  const ready = !!song && !!me;
  if (ready && typeof window !== "undefined") {
    const q = new URLSearchParams(location.search);
    const win = `${TAB_PREFIX}${me}`;
    if (q.get("song") !== song || q.get("win") !== win) {
      q.set("song", song!);
      q.set("win", win);
      history.replaceState(null, "", `${location.pathname}?${q}${location.hash}`);
    }
  }
  if (!ready)
    return (
      <div className="studio tablet-wait">
        <div className="tw-box">
          <div className="tw-dot" data-on={conn === "on" || undefined} />
          {conn === "none" ? "Open a project in OhMyDAW" : conn === "on" ? "Waiting for OhMyDAW…" : "Connecting…"}
        </div>
      </div>
    );
  return <RemoteEdit key={`${song}:${round}`} lang="en" />;
}
