"use client";

// De punch-balk (docs/punch.md): een rode strook onderin de liniaal met de lus, zoals de punch-range van Pro Tools en
// Cubase. Het midden slepen verschuift hem, een rand slepen maakt hem langer of korter (op het raster, met de vrije toets
// los), een klik zet auto-punch aan of uit, rechtsklik geeft het menu. Esc breekt het slepen af.

import { useEffect, useRef, useState } from "react";
import type { PunchRange } from "@/lib/punch";

export function PunchBar({ range, on, barW, total, snapTo, isFree, title, onChange, onToggle, onMenu, locked }: {
  range: PunchRange;
  on: boolean;
  barW: number;
  total: number;
  /** Op het raster (`free`: los ervan). */
  snapTo(bar: number, free: boolean): number;
  /** Of deze muisgebeurtenis "vrij van het raster" is (mouseHolds in EditWindow). */
  isFree(e: React.PointerEvent): boolean;
  title: string;
  onChange(r: PunchRange): void;
  onToggle(): void;
  onMenu(e: React.MouseEvent): void;
  /** Tijdens opnemen niet te verslepen. */
  locked?: boolean;
}) {
  const [drag, setDrag] = useState<{ mode: "move" | "start" | "end"; x0: number; r0: PunchRange; moved: boolean } | null>(null);
  const [live, setLive] = useState<PunchRange | null>(null);
  const liveRef = useRef<PunchRange | null>(null);
  useEffect(() => {
    if (!drag) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      liveRef.current = null;
      setLive(null);
      setDrag(null);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [drag]);
  const edgeAt = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const edge = Math.min(8, r.width / 4);
    return e.clientX - r.left < edge ? "start" : r.right - e.clientX < edge ? "end" : "move";
  };
  const r = live ?? range;
  return (
    <div
      className={`punchbar ${on ? "on" : ""} ${drag?.moved ? `drag-${drag.mode}` : ""}`}
      style={{ left: r.from * barW, width: Math.max(2, (r.to - r.from) * barW) }}
      title={title}
      onPointerMove={(e) => {
        if (!drag) {
          e.currentTarget.dataset.edge = edgeAt(e);
          return;
        }
        if (!drag.moved && Math.abs(e.clientX - drag.x0) < 3) return;
        const d = (e.clientX - drag.x0) / barW;
        const { from, to } = drag.r0;
        const free = isFree(e);
        const min = 1 / 16;
        let next: PunchRange;
        if (drag.mode === "move") {
          const f = Math.max(0, Math.min(total - (to - from), snapTo(from + d, free)));
          next = { from: f, to: f + (to - from) };
        } else if (drag.mode === "start") next = { from: Math.max(0, Math.min(to - min, snapTo(from + d, free))), to };
        else next = { from, to: Math.max(from + min, Math.min(total, snapTo(to + d, free))) };
        if (!drag.moved) setDrag({ ...drag, moved: true });
        liveRef.current = next;
        setLive(next);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0 || locked) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ mode: edgeAt(e), x0: e.clientX, r0: range, moved: false });
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (drag && !drag.moved) onToggle();
        else if (drag && liveRef.current) onChange(liveRef.current);
        liveRef.current = null;
        setLive(null);
        setDrag(null);
      }}
      onContextMenu={(e) => {
        e.stopPropagation();
        onMenu(e);
      }}
    />
  );
}
