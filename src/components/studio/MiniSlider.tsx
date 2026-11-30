"use client";

// Volume en pan in een spoorkop: een smalle balk die je verschuift. Slepen
// (links-rechts of op-neer) verzet hem, Shift is fijner, dubbelklik of Alt-klik
// zet hem terug (0 dB, midden). Volume volgt dezelfde fadercurve als de mixer.

import { useRef } from "react";
import { dbToFader, faderToDb, formatDb, formatPan } from "@/lib/mixer";

/** Op een tiende afgerond, en niets als -100 zodat het in JSON past. */
function store(db: number): number {
  if (!Number.isFinite(db) || db <= -100) return -100;
  return Math.round(db * 10) / 10;
}

export function MiniSlider({ kind, value, onChange, title }: { kind: "vol" | "pan"; value: number; onChange(v: number): void; title: string }) {
  const drag = useRef<{ x: number; y: number; p: number; w: number } | null>(null);
  // Positie van 0 tot 1.
  const p = kind === "vol" ? dbToFader(value) : (value + 1) / 2;
  const set = (pos: number) => {
    const q = Math.max(0, Math.min(1, pos));
    onChange(kind === "vol" ? store(faderToDb(q)) : Math.round((q * 2 - 1) * 100) / 100);
  };
  const reset = () => onChange(0);
  return (
    <div
      className={`mslider ${kind}`}
      title={title}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => { e.stopPropagation(); reset(); }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.altKey) return reset();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, p, w: e.currentTarget.getBoundingClientRect().width };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        // Naar rechts of omhoog is meer; wat het verst ging telt.
        const dx = e.clientX - d.x;
        const dy = d.y - e.clientY;
        const moved = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
        set(d.p + (moved / d.w) * (e.shiftKey ? 0.2 : 1));
      }}
      onPointerUp={() => void (drag.current = null)}
    >
      {kind === "vol" ? (
        <span className="fill" style={{ width: `${p * 100}%` }} />
      ) : (
        <span className="fill" style={{ left: `${Math.min(p, 0.5) * 100}%`, width: `${Math.abs(p - 0.5) * 100}%` }} />
      )}
      {kind === "vol" && <span className="zero" style={{ left: `${dbToFader(0) * 100}%` }} />}
      <span className="lbl">
        {kind}
        <b>{kind === "vol" ? formatDb(value) : formatPan(value)}</b>
      </span>
    </div>
  );
}
