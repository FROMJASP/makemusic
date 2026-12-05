"use client";

// De analyzer (docs/analyzer.md), effectenlijst stap 2: spectrum met piekhouder, goniometer (stereobeeld), correlatie en
// breedte van de master of een spoor. De monsters komen uit de motor (`watchScope`, engine/src/scope.rs); alles wordt
// buiten React om getekend in één beeldlus, React tekent alleen het venster en de bronkeuze.

import { useEffect, useRef, useState } from "react";
import { AN } from "@/i18n/analyzer";
import { fallTo, gonioPoint, holdPeaks, smooth } from "@/lib/analyzer";
import { hasEngine } from "@/lib/engine";
import { SCOPE_MASTER, watchScope, type ScopeFrame } from "@/lib/scope";
import { correlation, logCurve, stereoPower, stereoWidth } from "@/lib/spectrum";
import { Select } from "./Select";
import { useDragWindow } from "./useDragWindow";
import { useEscClose } from "./useEscClose";
import "./analyzer.css";

const FOLLOW = "__follow";
const FROM = 20;
const TO = 20000;
const FLOOR = -90;
const STORE = "ohmydaw-analyzer";

const loadSource = () => {
  try {
    return localStorage.getItem(STORE) ?? SCOPE_MASTER;
  } catch {
    return SCOPE_MASTER;
  }
};

export function AnalyzerWindow({ tracks, selected, onClose }: {
  tracks: { id: string; name: string }[];
  /** Het gekozen spoor (voor "Selected track"). */
  selected: string | null;
  onClose(): void;
}) {
  useEscClose(onClose);
  const win = useDragWindow("analyzer", 600);
  const [source, setSource] = useState(loadSource);
  const pick = source === FOLLOW ? selected : source;
  const target = pick && (pick === SCOPE_MASTER || tracks.some((t) => t.id === pick)) ? pick : SCOPE_MASTER;

  const specCv = useRef<HTMLCanvasElement>(null);
  const gonioCv = useRef<HTMLCanvasElement>(null);
  const corrTx = useRef<HTMLElement>(null);
  const corrBar = useRef<HTMLElement>(null);
  const widthTx = useRef<HTMLElement>(null);
  const widthBar = useRef<HTMLElement>(null);
  // De laatste monsters (null: niets nieuws sinds de vorige keer).
  const frame = useRef<ScopeFrame | null>(null);

  const choose = (v: string) => {
    setSource(v);
    try {
      localStorage.setItem(STORE, v);
    } catch {
      // Geen opslag: dan geldt de keuze voor nu.
    }
  };

  useEffect(() => {
    frame.current = null;
    return watchScope(target, (f) => {
      if (f) frame.current = f;
    });
  }, [target]);

  // Eén beeldlus: nieuwe monsters verwerken, laten zakken, tekenen.
  useEffect(() => {
    let spec: Float64Array | null = null;
    let peak: Float64Array | null = null;
    let age: Float64Array | null = null;
    let corr = 1;
    let width = 0;
    // De tijd sinds de vorige monsters: de meters stappen per nieuw blok, niet per beeld.
    let since = 0;
    let last = performance.now();
    let id = 0;
    const size = (c: HTMLCanvasElement) => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(c.clientWidth * dpr);
      const h = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const g = c.getContext("2d");
      g?.setTransform(dpr, 0, 0, dpr, 0, 0);
      return g;
    };
    const tick = (now: number) => {
      id = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const sc = specCv.current;
      const gc = gonioCv.current;
      if (!sc || !gc) return;
      const W = sc.clientWidth;
      const H = sc.clientHeight;
      const pts = Math.max(32, Math.round(W / 2));
      const f = frame.current;
      frame.current = null;
      if (!spec || spec.length !== pts) {
        spec = new Float64Array(pts).fill(FLOOR);
        peak = new Float64Array(pts).fill(FLOOR);
        age = new Float64Array(pts);
      }
      const now_ = f ? logCurve(stereoPower(f.l, f.r), f.sr, pts, FROM, TO, 1 / 12) : spec.map(() => FLOOR);
      for (let i = 0; i < pts; i++) now_[i] = Math.max(FLOOR, now_[i]);
      fallTo(spec, now_, dt);
      holdPeaks(peak!, age!, spec, dt);
      since += dt;
      if (f) {
        corr = smooth(corr, correlation(f.l, f.r), since);
        width = smooth(width, stereoWidth(f.l, f.r), since);
        since = 0;
      }

      // Spectrum.
      const g = size(sc);
      if (g) {
        const x = (hz: number) => (W * Math.log(hz / FROM)) / Math.log(TO / FROM);
        const y = (db: number) => (db / FLOOR) * H;
        g.clearRect(0, 0, W, H);
        g.lineWidth = 1;
        g.font = "10px system-ui, sans-serif";
        g.strokeStyle = "rgba(255,255,255,.07)";
        g.fillStyle = "rgba(255,255,255,.38)";
        for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
          const xx = Math.round(x(hz)) + 0.5;
          g.beginPath();
          g.moveTo(xx, 0);
          g.lineTo(xx, H);
          g.stroke();
          g.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, xx + 3, H - 4);
        }
        for (let db = -12; db > FLOOR; db -= 12) {
          const yy = Math.round(y(db)) + 0.5;
          g.beginPath();
          g.moveTo(0, yy);
          g.lineTo(W, yy);
          g.stroke();
          g.fillText(`${db}`, W - 24, yy - 3);
        }
        g.beginPath();
        g.moveTo(0, H);
        for (let i = 0; i < pts; i++) g.lineTo((i / (pts - 1)) * W, y(spec[i]));
        g.lineTo(W, H);
        g.closePath();
        g.fillStyle = "rgba(130,165,255,.22)";
        g.fill();
        g.strokeStyle = "rgba(160,190,255,.85)";
        g.beginPath();
        for (let i = 0; i < pts; i++) g[i ? "lineTo" : "moveTo"]((i / (pts - 1)) * W, y(spec[i]));
        g.stroke();
        g.strokeStyle = "rgba(233,237,245,.55)";
        g.beginPath();
        for (let i = 0; i < pts; i++) g[i ? "lineTo" : "moveTo"]((i / (pts - 1)) * W, y(peak![i]));
        g.stroke();
      }

      // Goniometer: het vorige beeld dooft uit, nieuwe punten erbovenop.
      const gg = size(gc);
      if (gg) {
        const S = gc.clientWidth;
        const half = S / 2;
        gg.globalCompositeOperation = "destination-out";
        gg.fillStyle = `rgba(0,0,0,${Math.min(1, dt * 6)})`;
        gg.fillRect(0, 0, S, S);
        gg.globalCompositeOperation = "source-over";
        if (f) {
          gg.fillStyle = "rgba(150,230,170,.55)";
          const n = f.l.length;
          const every = Math.max(1, Math.floor(n / 2048));
          for (let i = 0; i < n; i += every) {
            const [px, py] = gonioPoint(f.l[i], f.r[i]);
            gg.fillRect(half + px * half - 0.5, half - py * half - 0.5, 1.2, 1.2);
          }
        }
      }

      if (corrTx.current) corrTx.current.textContent = corr.toFixed(2);
      if (corrBar.current) corrBar.current.style.left = `${((corr + 1) / 2) * 100}%`;
      if (widthTx.current) widthTx.current.textContent = `${Math.round(width * 100)}%`;
      if (widthBar.current) widthBar.current.style.left = `${width * 100}%`;
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div className="anwin" role="dialog" aria-label={AN.title} style={win.style}>
      <div className="wt" {...win.handle}>
        <span>{AN.title}</span>
        <Select value={source === FOLLOW || tracks.some((t) => t.id === source) ? source : SCOPE_MASTER} onChange={(e) => choose(e.target.value)} title={AN.source}>
          <option value={SCOPE_MASTER}>{AN.master}</option>
          <option value={FOLLOW}>{AN.follow}</option>
          {tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <button className="b dark" onClick={onClose} aria-label={AN.close}>×</button>
      </div>
      <div className="anbody">
        <canvas ref={specCv} className="anspec" />
        <div className="anside">
          <div className="angonio">
            {/* Het raster apart: op het canvas zou het bij elk beeld dikker worden (het dooft maar langzaam uit). */}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><path d="M50 0V100M0 100 100 0M0 0 100 100" /></svg>
            <canvas ref={gonioCv} />
          </div>
          <div className="anmeter">
            <span>{AN.correlation}</span><b ref={corrTx}>1.00</b>
            <div className="anbar"><i ref={corrBar} /></div>
            <span>{AN.width}</span><b ref={widthTx}>0%</b>
            <div className="anbar w"><i ref={widthBar} style={{ left: "0%" }} /></div>
          </div>
        </div>
      </div>
      {!hasEngine() && <div className="annote">{AN.engineOnly}</div>}
    </div>
  );
}
