"use client";

import { useEffect, useRef } from "react";

/**
 * Een staande meter zoals in Pro Tools. Leest elk beeld zelf de bron uit en
 * schrijft rechtstreeks in de opmaak, buiten React om. Het cijfer is de hoogste
 * piek van de laatste twee seconden, rood vanaf nul. Twee bronnen geeft twee
 * balken naast elkaar (links en rechts).
 */
export function Meter({ sources, className = "" }: { sources: () => (AnalyserNode | null)[]; className?: string }) {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const readout = useRef<HTMLSpanElement>(null);
  const src = useRef(sources);
  useEffect(() => {
    src.current = sources;
  });
  const count = sources().length;

  useEffect(() => {
    let raf = 0;
    let buf: Float32Array<ArrayBuffer> | null = null;
    const held: number[] = [];
    let top = 0;
    let topAt = 0;
    let shown = "";
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const nodes = src.current();
      let loudest = 0;
      nodes.forEach((node, i) => {
        let peak = 0;
        if (node) {
          if (!buf || buf.length !== node.fftSize) buf = new Float32Array(node.fftSize);
          node.getFloatTimeDomainData(buf);
          for (const v of buf) peak = Math.max(peak, Math.abs(v));
        }
        loudest = Math.max(loudest, peak);
        // Langzaam laten zakken, anders flikkert de balk bij elke aanslag weg.
        held[i] = Math.max(peak, (held[i] ?? 0) * 0.9);
        const db = held[i] > 0 ? 20 * Math.log10(held[i]) : -60;
        const el = bars.current[i];
        if (!el) return;
        el.style.height = `${Math.max(0, Math.min(1, (db + 54) / 54)) * 100}%`;
        el.style.background = db > -3 ? "var(--red)" : db > -12 ? "var(--amber)" : "var(--green)";
      });
      const now = performance.now();
      if (loudest > top || now - topAt > 2000) {
        top = loudest;
        topAt = now;
      }
      const topDb = top > 0.0001 ? Math.round(20 * Math.log10(top)) : null;
      const label = topDb === null ? "" : `${topDb}`;
      const out = readout.current;
      if (out && label !== shown) {
        shown = label;
        out.textContent = label;
        out.style.color = topDb !== null && topDb >= 0 ? "var(--red)" : "var(--ink3)";
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [count]);

  return (
    <div className={`meter ${className}`}>
      <div className="bars">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className="bar">
            <span ref={(el) => void (bars.current[i] = el)} />
          </span>
        ))}
      </div>
      <span className="pk num" ref={readout} />
    </div>
  );
}
