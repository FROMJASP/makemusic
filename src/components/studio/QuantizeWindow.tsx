"use client";

// Audio kwantiseren (docs/quantize.md): een klein venster met raster, sterkte, swing, venster en
// gevoeligheid. Elke wijziging laat meteen horen en zien hoe het wordt (Preview); Quantize legt het
// vast als één stap voor ongedaan maken, Cancel of Esc zet alles terug.

import { useEffect, useRef, useState } from "react";
import { QZ } from "@/i18n/quantize";
import { STRETCH } from "@/i18n/stretch";
import type { QuantizeOpts } from "@/lib/audioQuantize";
import { useDragWindow } from "./useDragWindow";
import "./quantize.css";

export interface QuantizeSettings extends QuantizeOpts {
  sensitivity: number;
  linked: boolean;
  mode: "poly" | "rhythmic";
}

/** Rasters in kwartnoten: 1/4 tot 1/32 en de triolen. */
const GRIDS: { label: string; q: number }[] = [
  { label: "1/4", q: 1 },
  { label: "1/8", q: 0.5 },
  { label: "1/16", q: 0.25 },
  { label: "1/32", q: 0.125 },
  { label: "1/8T", q: 1 / 3 },
  { label: "1/16T", q: 1 / 6 },
];

const KEY = "ohmydaw-quantize-audio";

/** De laatst gebruikte instellingen (per computer). */
export function lastQuantize(): QuantizeSettings {
  const base: QuantizeSettings = { grid: 0.25, strength: 100, swing: 0, window: 100, sensitivity: 70, linked: true, mode: "rhythmic" };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return base;
  }
}

export function QuantizeWindow({ regions, tracks, initial, count, onPreview, onApply, onClose }: {
  regions: number;
  tracks: number;
  initial: QuantizeSettings;
  /** Hoeveel aanslagen er meedoen bij deze gevoeligheid. */
  count(sensitivity: number): number;
  onPreview(o: QuantizeSettings | null): void;
  onApply(o: QuantizeSettings): void;
  onClose(): void;
}) {
  const win = useDragWindow("quantize", 320, () => ({ x: Math.round((window.innerWidth - 320) / 2), y: 140 }));
  const [o, setO] = useState(initial);
  const [preview, setPreview] = useState(true);
  const set = (p: Partial<QuantizeSettings>) => setO((v) => ({ ...v, ...p }));

  // Voorbeeld: kort na de laatste wijziging (de motor rekent de stukken opnieuw uit).
  const previewRef = useRef(onPreview);
  useEffect(() => {
    previewRef.current = onPreview;
  });
  useEffect(() => {
    const t = window.setTimeout(() => previewRef.current(preview ? o : null), 120);
    return () => window.clearTimeout(t);
  }, [o, preview]);

  const apply = () => {
    localStorage.setItem(KEY, JSON.stringify(o));
    onApply(o);
  };
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        applyRef.current();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  const slider = (label: string, k: "strength" | "swing" | "window" | "sensitivity") => (
    <label className="qz-p" data-qz={k}>
      <span>{label}</span>
      <input type="range" min={0} max={100} step={1} value={o[k]}
        onChange={(e) => set({ [k]: Number(e.target.value) })}
        onDoubleClick={() => set({ [k]: k === "swing" ? 0 : k === "sensitivity" ? 70 : 100 })}
        onKeyDown={(e) => e.stopPropagation()} />
      <em>{o[k]}%</em>
    </label>
  );
  const n = count(o.sensitivity);

  return (
    <div className="fxwin qzwin" role="dialog" aria-label={QZ.title} style={{ ...win.style, width: 320 }}>
      <div className="wt" {...win.handle}>
        <span>{QZ.title}</span>
        <button className="b dark x" title={QZ.close} onClick={onClose}>×</button>
      </div>
      <div className="fxb">
        <div className="qz-row">
          <span>{QZ.grid}</span>
          <span className="seg qz-grid">
            {GRIDS.map((g) => (
              <button key={g.label} className={`b dark ${Math.abs(o.grid - g.q) < 1e-9 ? "on" : ""}`} onClick={() => set({ grid: g.q })}>{g.label}</button>
            ))}
          </span>
        </div>
        {slider(QZ.strength, "strength")}
        {slider(QZ.swing, "swing")}
        {slider(QZ.window, "window")}
        {slider(QZ.sensitivity, "sensitivity")}
        <div className="qz-row">
          <span>{QZ.algorithm}</span>
          <span className="seg">
            <button className={`b dark ${o.mode === "poly" ? "on" : ""}`} onClick={() => set({ mode: "poly" })}>{STRETCH.poly}</button>
            <button className={`b dark ${o.mode === "rhythmic" ? "on" : ""}`} onClick={() => set({ mode: "rhythmic" })}>{STRETCH.rhythmic}</button>
          </span>
        </div>
        {tracks > 1 && (
          <label className="qz-c" title={QZ.linkedHint}>
            <input type="checkbox" checked={o.linked} onChange={(e) => set({ linked: e.target.checked })} />
            <span>{QZ.linked}</span>
          </label>
        )}
        <div className="qz-f">
          <label className="qz-c">
            <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
            <span>{QZ.preview}</span>
          </label>
          <em className="qz-n">{n ? QZ.found(n, regions) : QZ.nothing}</em>
        </div>
        <div className="qz-b">
          <button className="b dark" onClick={onClose}>{QZ.cancel}</button>
          <button className="b dark on" disabled={!n} onClick={apply}>{QZ.apply}</button>
        </div>
      </div>
    </div>
  );
}
