"use client";

// Volume en meter in één liggende balk, zoals in de spoorkoppen van Logic en
// Ableton: het niveau loopt van links naar rechts door de balk, en het greepje
// erop is de fader. Slepen verzet het volume (Shift fijner), dubbelklik of
// Alt-klik zet hem op 0 dB. Twee bronnen geeft twee banen (links en rechts).
// Meter en fader delen één schaal, dus 0 dB staat voor allebei op dezelfde plek.

import { useEffect, useRef } from "react";
import { formatDb } from "@/lib/mixer";

const FLOOR = -60;
const CEIL = 12;
const CURVE = 1.6;
const RELEASE_DB_S = 24;
const HOLD_MS = 1500;
const PEAK_FALL_DB_S = 12;

/** dB naar een plek van 0 tot 1 (bovenin ruimer, zoals een fader). */
export function mfPos(db: number): number {
  const x = Math.max(0, Math.min(1, (db - FLOOR) / (CEIL - FLOOR)));
  return Math.pow(x, CURVE);
}
/** En terug; helemaal links is niets (-100, zoals overal in de app). */
export function mfDb(pos: number): number {
  if (pos <= 0.0005) return -100;
  return FLOOR + Math.pow(Math.max(0, Math.min(1, pos)), 1 / CURVE) * (CEIL - FLOOR);
}
const store = (db: number) => (db <= -100 ? -100 : Math.round(db * 10) / 10);

export function MeterFader({
  db, onChange, sources, meter = true, title, vertical = false,
}: {
  /** Staand (een fader van onder naar boven), anders liggend. */
  vertical?: boolean;
  db: number;
  onChange(db: number): void;
  sources: () => (AnalyserNode | null)[];
  /** Zonder meter is het alleen de fader. */
  meter?: boolean;
  title: string;
}) {
  const covers = useRef<(HTMLSpanElement | null)[]>([]);
  const peaks = useRef<(HTMLSpanElement | null)[]>([]);
  const clip = useRef<HTMLSpanElement>(null);
  const src = useRef(sources);
  const drag = useRef<{ x: number; p: number; w: number } | null>(null);
  const vert = useRef(vertical);
  useEffect(() => {
    src.current = sources;
    vert.current = vertical;
  });
  const lanes = meter ? Math.max(1, sources().length) : 0;

  useEffect(() => {
    if (!lanes) return;
    let raf = 0;
    let buf: Float32Array<ArrayBuffer> | null = null;
    const level: number[] = [];
    const peak: number[] = [];
    const peakAt: number[] = [];
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      src.current().forEach((node, i) => {
        let p = 0;
        if (node) {
          if (!buf || buf.length !== node.fftSize) buf = new Float32Array(node.fftSize);
          node.getFloatTimeDomainData(buf);
          for (const v of buf) p = Math.max(p, Math.abs(v));
        }
        const d = p > 0 ? 20 * Math.log10(p) : FLOOR;
        const cur = level[i] ?? FLOOR;
        level[i] = d >= cur ? d : Math.max(d, cur - RELEASE_DB_S * dt);
        if (level[i] >= (peak[i] ?? FLOOR)) {
          peak[i] = level[i];
          peakAt[i] = now;
        } else if (now - (peakAt[i] ?? 0) > HOLD_MS) {
          peak[i] = Math.max(level[i], (peak[i] ?? FLOOR) - PEAK_FALL_DB_S * dt);
        }
        if (d >= 0) clip.current?.classList.add("on");
        const c = covers.current[i];
        if (c) c.style.transform = vert.current ? `scaleY(${1 - mfPos(level[i])})` : `scaleX(${1 - mfPos(level[i])})`;
        const pk = peaks.current[i];
        if (pk) {
          if (vert.current) pk.style.bottom = `${mfPos(peak[i]) * 100}%`;
          else pk.style.left = `${mfPos(peak[i]) * 100}%`;
          pk.style.opacity = peak[i] > FLOOR + 1 ? "1" : "0";
        }
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lanes]);

  const p = mfPos(db);
  return (
    <div
      className={`mfader ${vertical ? "v" : ""}`}
      title={title}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onChange(0);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        if (e.altKey) return onChange(0);
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        // Naast het greepje klikken springt erheen; op het greepje pak je het vast.
        const len = vertical ? r.height : r.width;
        const at = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
        const start = Math.abs(at - p) * len > 8 ? at : p;
        if (start !== p) onChange(store(mfDb(start)));
        drag.current = { x: vertical ? -e.clientY : e.clientX, p: start, w: len };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const now = vertical ? -e.clientY : e.clientX;
        onChange(store(mfDb(d.p + ((now - d.x) / d.w) * (e.shiftKey ? 0.2 : 1))));
      }}
      onPointerUp={() => void (drag.current = null)}
    >
      <span className="lanes">
        {Array.from({ length: lanes }, (_, i) => (
          <span key={i} className="lane">
            <span className="fill" />
            <span className="cover" ref={(el) => void (covers.current[i] = el)} />
            <span className="peak" ref={(el) => void (peaks.current[i] = el)} />
          </span>
        ))}
      </span>
      <span className="zero" style={vertical ? { bottom: `${mfPos(0) * 100}%` } : { left: `${mfPos(0) * 100}%` }} />
      <span className="clip" ref={clip} onClick={(e) => { e.stopPropagation(); e.currentTarget.classList.remove("on"); }} />
      <span className="knob" style={vertical ? { bottom: `${p * 100}%` } : { left: `${p * 100}%` }} />
      <span className="val num">{formatDb(db)}</span>
    </div>
  );
}
