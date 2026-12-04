"use client";

// De markers op hun liniaal (docs/markers.md): een vlaggetje per marker met nummer en naam in zijn kleur. Klik gaat
// erheen, slepen verplaatst (op het raster, de vrije toets los), dubbelklik hernoemt, rechtsklik geeft het menu. Een
// dubbelklik op een lege plek maakt een marker (in EditWindow, op de liniaal zelf). Esc breekt het slepen af.

import { useEffect, useRef, useState } from "react";
import { inkOn } from "@/lib/ink";
import { markerColor, type Marker } from "@/lib/markers";
import "./markers.css";

export function MarkerRuler({ markers, barW, snapTo, isFree, onGo, onMove, onRename, onMenu }: {
  markers: readonly Marker[];
  barW: number;
  snapTo(bar: number, free: boolean): number;
  isFree(e: React.PointerEvent): boolean;
  onGo(m: Marker): void;
  onMove(id: string, at: number): void;
  onRename(m: Marker): void;
  onMenu(e: React.MouseEvent, m: Marker): void;
}) {
  const [drag, setDrag] = useState<{ id: string; x0: number; at0: number; at: number; moved: boolean } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  useEffect(() => {
    if (!drag) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setDrag(null);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [drag]);
  return (
    <>
      {markers.map((m) => {
        const at = drag?.id === m.id ? drag.at : m.at;
        const c = markerColor(m);
        return (
          <span
            key={m.id}
            className={`mkr ${drag?.id === m.id && drag.moved ? "drag" : ""}`}
            data-marker={m.num}
            style={{ left: at * barW, background: c, color: inkOn(c) }}
            title={`${m.num}  ${m.name}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ id: m.id, x0: e.clientX, at0: m.at, at: m.at, moved: false });
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d || d.id !== m.id) return;
              if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
              setDrag({ ...d, moved: true, at: snapTo(d.at0 + (e.clientX - d.x0) / barW, isFree(e)) });
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              const d = dragRef.current;
              setDrag(null);
              if (!d || d.id !== m.id) return;
              if (!d.moved) onGo(m);
              else if (Math.abs(d.at - m.at) > 1e-9) onMove(m.id, d.at);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onRename(m);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onMenu(e, m);
            }}
          >
            <b className="num">{m.num}</b>
            {m.name}
          </span>
        );
      })}
    </>
  );
}
