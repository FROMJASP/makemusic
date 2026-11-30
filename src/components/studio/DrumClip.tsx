"use client";

// Een patroonblok op een drumspoor. Je ziet het patroon klein terug, herhaald
// over de lengte van het blok. Slepen verplaatst, de rechterrand slepen maakt
// het blok langer of korter, dubbelklik opent het patroon in de sequencer.

import { inkOn } from "@/lib/ink";
import { useState } from "react";
import { patternBars, snapBars, type DrumClip, type Pad, type Pattern } from "@/lib/drums";

export function DrumClipView({
  clip, pattern, pads, color, barW, grid, selected, hint, onSelect, onCommit, onOpen, onMenu,
}: {
  clip: DrumClip;
  pattern: Pattern | undefined;
  pads: Pad[];
  color: string;
  barW: number;
  grid: number;
  selected: boolean;
  hint: string;
  onSelect(): void;
  onCommit(c: DrumClip): void;
  onOpen(): void;
  onMenu(e: React.MouseEvent): void;
}) {
  const [drag, setDrag] = useState<{ mode: "move" | "len"; x: number; orig: DrumClip; cur: DrumClip; moved: boolean } | null>(null);
  const c = drag?.cur ?? clip;
  const len = pattern ? patternBars(pattern) : 1;
  const reps = Math.min(64, Math.ceil(c.bars / len));

  const down = (mode: "move" | "len") => (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ mode, x: e.clientX, orig: clip, cur: clip, moved: false });
  };
  const move = (e: React.PointerEvent<HTMLElement>) => {
    if (!drag) return;
    const dx = (e.clientX - drag.x) / barW;
    // Drumblokken liggen standaard op hele maten; een fijner raster mag ook, Alt is vrij.
    const g = e.altKey ? 0 : grid || 1;
    const o = drag.orig;
    const cur = drag.mode === "move" ? { ...o, start: snapBars(o.start + dx, g) } : { ...o, bars: Math.max(0.25, snapBars(o.bars + dx, g)) };
    setDrag({ ...drag, cur, moved: drag.moved || Math.abs(e.clientX - drag.x) > 2 });
  };
  const up = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (!drag) return;
    const { moved, cur } = drag;
    setDrag(null);
    if (moved) onCommit(cur);
    else onSelect();
  };

  const rows = pads.length || 1;
  return (
    <div
      className={`clip dc ${selected ? "selected" : ""} ${drag ? "dragging" : ""}`}
      style={{ left: c.start * barW, width: Math.max(4, c.bars * barW - 1), background: `color-mix(in srgb, ${color} 55%, #262628)` }}
      title={`${pattern?.name ?? ""}. ${hint}`}
      onPointerDown={down("move")}
      onPointerMove={move}
      onPointerUp={up}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onContextMenu={onMenu}
    >
      <span className="cn" style={{ background: color, color: inkOn(color), ["--tc" as string]: color }}>{pattern?.name ?? "?"}</span>
      {pattern && (
        <svg className="dots" viewBox={`0 0 ${reps * pattern.steps} ${rows}`} preserveAspectRatio="none" style={{ width: reps * len * barW }}>
          {Array.from({ length: reps }, (_, r) =>
            pads.map((pad, y) =>
              (pattern.hits[pad.id] ?? []).map((v, x) =>
                v > 0 ? <rect key={`${r}-${pad.id}-${x}`} x={r * pattern.steps + x + 0.12} y={y + 0.15} width={0.76} height={0.7} opacity={0.35 + v * 0.6} /> : null,
              ),
            ),
          )}
          {Array.from({ length: reps - 1 }, (_, r) => (
            <line key={r} x1={(r + 1) * pattern.steps} x2={(r + 1) * pattern.steps} y1={0} y2={rows} />
          ))}
        </svg>
      )}
      <span className="edge r" onPointerDown={down("len")} onPointerMove={move} onPointerUp={up} />
    </div>
  );
}
