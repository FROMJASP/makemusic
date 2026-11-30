"use client";

// Een kleur voor een spoor kiezen: een palet zoals in Pro Tools, een eigen kleur,
// of terug naar de standaard. Verschijnt bij de muis; klik ernaast of Esc sluit.

import { useEffect, useRef } from "react";

export const PALETTE = [
  "#e05a4f", "#e7803b", "#e7a33b", "#d9c23f", "#a8c94f", "#6cc251", "#3fbf7f", "#3fbf9f",
  "#3fb3c4", "#3aa0c9", "#4a86d8", "#5f6fe6", "#7b7bf0", "#9a6fe8", "#b58ae8", "#d06fd0",
  "#e0629a", "#e07a7a", "#c9a26a", "#a5876a", "#8c8c8c", "#b5b5b5", "#6f8796", "#5b9e8f",
];

export function ColorPicker({
  x, y, value, onPick, onClose, labels,
}: {
  x: number; y: number; value: string | undefined;
  onPick(color: string | undefined): void; onClose(): void;
  labels: { custom: string; reset: string };
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  // Binnen het venster houden.
  const left = Math.min(x, (typeof window === "undefined" ? 9999 : window.innerWidth) - 212);
  const top = Math.min(y, (typeof window === "undefined" ? 9999 : window.innerHeight) - 150);
  return (
    <div ref={ref} className="colorpick" style={{ left, top }} onClick={(e) => e.stopPropagation()}>
      <div className="sw">
        {PALETTE.map((c) => (
          <button key={c} className={value === c ? "on" : ""} style={{ background: c }} title={c} onClick={() => { onPick(c); onClose(); }} />
        ))}
      </div>
      <div className="ft">
        <label className="b">
          {labels.custom}
          <input type="color" defaultValue={value ?? "#e7a33b"} onChange={(e) => onPick(e.target.value)} />
        </label>
        <button className="b dark" onClick={() => { onPick(undefined); onClose(); }}>{labels.reset}</button>
      </div>
    </div>
  );
}
