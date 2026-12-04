"use client";

// De markerlijst (docs/markers.md), zoals Memory Locations in Pro Tools en de Marker List van Logic: nummer, naam,
// plek in maten en tijd, kleur. Klik gaat erheen, dubbelklik op de naam hernoemt, rechtsklik geeft het menu van de
// marker, + zet er een op de cursor. Een los venster, te slepen aan de kop.

import { useEffect } from "react";
import { MK } from "@/i18n/markers";
import { inkOn } from "@/lib/ink";
import { markerColor, sortMarkers, type Marker } from "@/lib/markers";
import { useDragWindow } from "./useDragWindow";
import "./edits.css";
import "./markers.css";

export function MarkerList({ markers, current, where, onGo, onAdd, onRename, onMenu, onClose }: {
  markers: readonly Marker[];
  /** De marker waar de cursor nu op of na staat. */
  current: string | null;
  /** Plek als tekst: maat.tel en tijd. */
  where(at: number): { bbt: string; time: string };
  onGo(m: Marker): void;
  onAdd(): void;
  onRename(m: Marker): void;
  onMenu(e: React.MouseEvent, m: Marker): void;
  onClose(): void;
}) {
  const win = useDragWindow("markers", 340);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div className="edwin mkl" role="dialog" aria-label={MK.title} style={{ ...win.style, width: 340 }}>
      <div className="edwin-h" {...win.handle}>
        <b>{MK.title}</b>
        <span>
          <button className="x" title={MK.add} onClick={onAdd}>+</button>
          <button className="x" title={MK.close} onClick={onClose}>×</button>
        </span>
      </div>
      <div className="uh-list">
        {sortMarkers(markers).map((m) => {
          const w = where(m.at);
          const c = markerColor(m);
          return (
            <button key={m.id} className={`uh-row mkl-row ${m.id === current ? "cur" : ""}`} data-marker={m.num}
              onClick={() => onGo(m)} onDoubleClick={() => onRename(m)} onContextMenu={(e) => { e.preventDefault(); onMenu(e, m); }}>
              <span className="mkl-n num" style={{ background: c, color: inkOn(c) }}>{m.num}</span>
              <span className="uh-l">{m.name}</span>
              <span className="mkl-at num">{w.bbt}</span>
              <span className="mkl-at num">{w.time}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
