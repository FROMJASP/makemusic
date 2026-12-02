"use client";

// Het Edit-venster staand: bovenaan de sporen naast elkaar (naam, knoppen, fader,
// meter), daaronder loopt de tijd naar beneden en de playhead als een lijn mee.
// Zelfde project, zelfde regions: alleen gedraaid. Klikken zet de cursor, slepen
// maakt een selectie, een region klik je aan en sleep je naar een andere tijd.

import { useEffect, useRef, useState } from "react";
import type { Take } from "@/db/schema";
import type { TrackSpec } from "@/lib/song";
import { barSec, bpmFor, snap, type BpmOf, type Region } from "@/lib/regions";
import type { DrumClip } from "@/lib/drums";
import { peaksFor } from "@/lib/comp";
import { takeSeconds } from "@/lib/regions";
import { inkOn } from "@/lib/ink";
import { waveHeight } from "@/lib/waveform";
import { useLayout } from "./LayoutUI";

export interface VColumn {
  tr: TrackSpec;
  color: string;
  depth: 0 | 1;
  regions: Region[];
  drums: DrumClip[];
}

export function VerticalEdit({
  columns, takes, barH, shown, total, bpm, regionBpm, grid, cursor, sel, selRegion, sections, headRef,
  renderHead, onCursor, onSel, onSelectRegion, onMoveRegion, onRegionMenu, playing,
}: {
  columns: VColumn[];
  takes: Take[];
  /** Pixels per maat, langs de tijd (dezelfde zoom als liggend). */
  barH: number;
  shown: number;
  total: number;
  bpm: number;
  /** Tempo per region (tape-stand); zonder het tempo van het stuk. */
  regionBpm?: BpmOf;
  grid: number;
  cursor: number;
  sel: { from: number; to: number } | null;
  selRegion: { trackId: string; id: string } | null;
  sections: { name: string; start: number }[];
  headRef: React.RefObject<HTMLDivElement | null>;
  renderHead(c: VColumn): React.ReactNode;
  onCursor(at: number): void;
  onSel(range: { from: number; to: number } | null): void;
  onSelectRegion(trackId: string, r: Region): void;
  onMoveRegion(trackId: string, r: Region): void;
  onRegionMenu(e: React.MouseEvent, trackId: string, r: Region): void;
  playing: boolean;
}) {
  const height = shown * barH;
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const atY = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(total, (e.clientY - r.top) / barH));
  };
  const grid0 = (e: React.PointerEvent) => (e.altKey ? 0 : grid);

  return (
    <div className="vedit" style={{ ["--barh" as string]: `${barH}px` }}>
      <div className="vhead">
        <div className="vcorner" />
        {columns.map((c) => (
          <div key={c.tr.id} className={`vcol-h ${c.depth ? "member" : ""} ${c.tr.kind === "group" ? "isgroup" : ""}`} style={{ borderTopColor: c.color }}>
            {renderHead(c)}
          </div>
        ))}
      </div>
      <div className="vbody" style={{ height }}>
        <div className="vruler">
          {Array.from({ length: Math.ceil(shown) }, (_, i) => (
            <span key={i} className={`vbar ${i >= total ? "after" : ""}`} style={{ top: i * barH }}>
              {i + 1}
            </span>
          ))}
          {sections.map((sec) => (
            <span key={`${sec.name}-${sec.start}`} className="vsec" style={{ top: sec.start * barH }}>
              {sec.name}
            </span>
          ))}
        </div>
        <div
          className="vlanes"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const at = snap(atY(e), grid0(e));
            drag.current = { start: at, moved: false };
            onCursor(Math.min(total, at));
            onSel(null);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const b = snap(atY(e), grid0(e));
            if (Math.abs(b - d.start) < 1e-6) return;
            d.moved = true;
            onSel({ from: Math.min(d.start, b), to: Math.max(d.start, b) });
          }}
          onPointerUp={() => void (drag.current = null)}
        >
          {columns.map((c) => (
            <div key={c.tr.id} className={`vlane ${c.tr.kind === "group" ? "isgroup" : ""}`}>
              {c.regions.map((r) => (
                <VRegion
                  key={r.id}
                  r={r}
                  take={takes.find((t) => t.id === r.takeId)}
                  color={c.color}
                  barH={barH}
                  bpm={bpmFor(regionBpm ?? bpm, r)}
                  grid={grid}
                  selected={selRegion?.id === r.id}
                  onSelect={() => onSelectRegion(c.tr.id, r)}
                  onMove={(next) => onMoveRegion(c.tr.id, next)}
                  onMenu={(e) => onRegionMenu(e, c.tr.id, r)}
                />
              ))}
              {c.drums.map((d) => (
                <div key={d.id} className="vclip drum" style={{ top: d.start * barH, height: d.bars * barH, background: `color-mix(in srgb, ${c.color} 55%, #262628)` }}>
                  <span className="cn" style={{ background: c.color, color: inkOn(c.color) }}>{c.tr.name}</span>
                </div>
              ))}
            </div>
          ))}
          {total < shown && <div className="vend" style={{ top: total * barH }} />}
          {sel && <div className="vsel" style={{ top: sel.from * barH, height: (sel.to - sel.from) * barH }} />}
          <div className={`vcursor ${playing ? "blink" : ""}`} style={{ top: cursor * barH }} />
          <div className="vplayhead" ref={headRef} style={{ opacity: playing ? 1 : 0 }} />
        </div>
      </div>
    </div>
  );
}

/** Een region staand: naam bovenaan, de golfvorm van boven naar beneden. */
function VRegion({ r, take, color, barH, bpm, grid, selected, onSelect, onMove, onMenu }: {
  r: Region; take: Take | undefined; color: string; barH: number; bpm: number; grid: number; selected: boolean;
  onSelect(): void; onMove(next: Region): void; onMenu(e: React.MouseEvent): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scale = useLayout().waveform ?? "db";
  const [drag, setDrag] = useState<{ y: number; start: number; moved: boolean; cur: number } | null>(null);
  const s = barSec(bpm);
  const start = drag ? drag.cur : r.start;
  const h = Math.max(3, (r.length / s) * barH);

  useEffect(() => {
    let alive = true;
    if (!take) return;
    const dur = takeSeconds(take) || 1;
    void peaksFor(take.id, Math.max(64, Math.min(12000, Math.round(dur * 60)))).then((lanes) => {
      const c = canvas.current;
      if (!alive || !c || !lanes.length) return;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.max(1, Math.round(c.clientWidth * dpr));
      c.height = Math.max(1, Math.round(c.clientHeight * dpr));
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = "rgba(0,0,0,.62)";
      const level = Math.min(2, Math.pow(10, (r.gainDb ?? 0) / 20));
      const a = r.offset / dur;
      const b = (r.offset + r.length) / dur;
      const cols = Math.min(2, lanes.length);
      const colW = c.width / cols;
      for (let k = 0; k < cols; k++) {
        const lane = lanes[k];
        const n = lane.length;
        const mid = colW * k + colW / 2;
        for (let y = 0; y < c.height; y++) {
          const t = a + ((b - a) * y) / c.height;
          const v = waveHeight((lane[Math.min(n - 1, Math.floor(t * n))] ?? 0) * level, scale);
          const half = Math.max(0.5, v * (colW / 2 - 1));
          ctx.fillRect(mid - half, y, half * 2, 1);
        }
      }
    });
    return () => {
      alive = false;
    };
  }, [take, r.offset, r.length, r.gainDb, h, scale]);

  return (
    <div
      className={`vclip ${selected ? "selected" : ""} ${drag?.moved ? "dragging" : ""}`}
      style={{ top: start * barH, height: h, background: `color-mix(in srgb, ${color} 62%, #262628)` }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ y: e.clientY, start: r.start, moved: false, cur: r.start });
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const dy = (e.clientY - drag.y) / barH;
        const moved = drag.moved || Math.abs(e.clientY - drag.y) > 2;
        setDrag({ ...drag, moved, cur: Math.max(0, snap(drag.start + dy, e.altKey ? 0 : grid)) });
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        const d = drag;
        setDrag(null);
        if (d?.moved) onMove({ ...r, start: d.cur });
        else onSelect();
      }}
      onContextMenu={onMenu}
    >
      <span className="cn" style={{ background: color, color: inkOn(color), ["--tc" as string]: color }}>{take?.name ?? ""}</span>
      <canvas ref={canvas} />
    </div>
  );
}
