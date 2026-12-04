"use client";

// Scratch Pads (docs/scratchpads.md): tabs boven de linialen, Song en de pads. Een klik wisselt wat de tijdlijn toont
// (een undo-stap, scratchPads.ts), + maakt een nieuwe pad, rechtsklik geeft hernoemen, dupliceren en weghalen.

import { PADS } from "@/i18n/pads";
import "./pads.css";

export function PadTabs({ pads, active, onSwitch, onNew, onMenu }: {
  pads: { id: string; name: string }[];
  active: string;
  onSwitch(id: string): void;
  onNew(): void;
  onMenu(e: React.MouseEvent, id: string): void;
}) {
  return (
    <div className="padtabs" role="tablist" title={PADS.hint}>
      {pads.map((p) => (
        <button
          key={p.id}
          role="tab"
          aria-selected={p.id === active}
          className={`padtab ${p.id === active ? "on" : ""} ${p.id !== "song" ? "pad" : ""}`}
          onClick={() => p.id !== active && onSwitch(p.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onMenu(e, p.id);
          }}
        >
          {p.name}
        </button>
      ))}
      <button className="padtab add" title={PADS.newPad} aria-label={PADS.newPad} onClick={onNew}>+</button>
    </div>
  );
}
