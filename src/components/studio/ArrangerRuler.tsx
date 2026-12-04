"use client";

// Arranger-spoor (docs/arranger.md), zoals Studio One: de delen als blokken op een eigen liniaal. Slepen verplaatst een
// deel met alles erin (een streep toont waar het landt), met Cmd/Ctrl een kopie; Delete of het menu haalt het weg,
// dubbelklik hernoemt. Het rekenwerk staat in src/lib/arranger.ts; EditWindow voert het uit (één undo-stap).

import { useRef, useState } from "react";
import { ARR } from "@/i18n/arranger";
import type { MenuItem } from "./ContextMenu";
import "./arranger.css";

export interface ArrangerBlock {
  name: string;
  from: number;
  len: number;
  color: string;
}

export function ArrangerRuler({ blocks, barW, onMove, onDelete, onRename, onSplit, openMenu }: {
  blocks: ArrangerBlock[];
  barW: number;
  /** Deel `from` naar de plek vóór deel `to` (`to` = aantal: achteraan); `copy` laat het origineel staan. */
  onMove(from: number, to: number, copy: boolean): void;
  onDelete(i: number): void;
  onRename(i: number): void;
  /** Het deel in tweeën op maat `bar`. */
  onSplit(bar: number): void;
  openMenu(e: React.MouseEvent, items: MenuItem[]): void;
}) {
  const [drag, setDrag] = useState<{ i: number; dx: number; to: number | null; copy: boolean } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const host = useRef<HTMLDivElement>(null);
  // De dichtstbijzijnde grens tussen de delen bij een plek in maten.
  const boundaryAt = (bar: number) => {
    let best = 0;
    let dist = Infinity;
    for (let k = 0; k <= blocks.length; k++) {
      const b = k < blocks.length ? blocks[k].from : blocks.length ? blocks[blocks.length - 1].from + blocks[blocks.length - 1].len : 0;
      if (Math.abs(b - bar) < dist) {
        dist = Math.abs(b - bar);
        best = k;
      }
    }
    return best;
  };
  const edgeOf = (k: number) => (k < blocks.length ? blocks[k].from : blocks.length ? blocks[blocks.length - 1].from + blocks[blocks.length - 1].len : 0);

  const down = (e: React.PointerEvent<HTMLButtonElement>, i: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setSel(i);
    e.currentTarget.focus();
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      // Het midden van het blok bepaalt waar het landt.
      const mid = blocks[i].from + blocks[i].len / 2 + (ev.clientX - x0) / barW;
      const to = boundaryAt(mid - blocks[i].len / 2);
      setDrag({ i, dx: ev.clientX - x0, to, copy: ev.metaKey || ev.ctrlKey });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      setDrag(null);
      if (!moved) return;
      const mid = blocks[i].from + (ev.clientX - x0) / barW;
      const to = boundaryAt(mid);
      const copy = ev.metaKey || ev.ctrlKey;
      if (copy || (to !== i && to !== i + 1)) onMove(i, to, copy);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
  };

  return (
    <div className="arranger" ref={host}>
      {blocks.map((b, i) => (
        <button
          key={i}
          className={`arrblk ${sel === i ? "sel" : ""} ${drag?.i === i ? "lifted" : ""}`}
          style={{ left: b.from * barW, width: Math.max(4, b.len * barW - 1), ["--ac" as string]: b.color, ...(drag?.i === i && !drag.copy ? { transform: `translateX(${drag.dx}px)` } : {}) }}
          title={b.name}
          onPointerDown={(e) => down(e, i)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onRename(i);
          }}
          onKeyDown={(e) => {
            if (e.key === "Delete" || e.key === "Backspace") {
              e.preventDefault();
              e.stopPropagation();
              onDelete(i);
              setSel(null);
            }
          }}
          onBlur={() => setSel((s) => (s === i ? null : s))}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setSel(i);
            const r = host.current?.getBoundingClientRect();
            const bar = r ? Math.round((e.clientX - r.left) / barW) : b.from;
            openMenu(e, [
              { kind: "title", label: b.name },
              { label: ARR.split, disabled: bar <= b.from || bar >= b.from + b.len, onClick: () => onSplit(bar) },
              { label: ARR.rename, onClick: () => onRename(i) },
              { label: ARR.duplicate, onClick: () => onMove(i, i + 1, true) },
              { label: ARR.remove, onClick: () => onDelete(i) },
            ]);
          }}
        >
          <span>{b.name}</span>
        </button>
      ))}
      {drag?.copy && (
        <div className="arrblk ghost" style={{ left: blocks[drag.i].from * barW + drag.dx, width: Math.max(4, blocks[drag.i].len * barW - 1), ["--ac" as string]: blocks[drag.i].color }}>
          <span>{blocks[drag.i].name}</span>
        </div>
      )}
      {drag && drag.to !== null && <div className="arrdrop" style={{ left: edgeOf(drag.to) * barW - 1 }} />}
    </div>
  );
}
