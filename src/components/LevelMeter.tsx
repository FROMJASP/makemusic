"use client";

import { useEffect, useRef } from "react";

/**
 * Hoe hard er binnenkomt. Leest zelf elk beeld de meter uit en schrijft
 * rechtstreeks in de opmaak: dit zestig keer per seconde door React duwen zou
 * de hele werkplek laten hertekenen.
 */
export function LevelMeter({
  analyser,
  height = 10,
}: {
  analyser: () => AnalyserNode | null;
  height?: number;
}) {
  const fill = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    let buf: Float32Array<ArrayBuffer> | null = null;
    let held = 0;

    function tick() {
      raf = requestAnimationFrame(tick);
      const node = analyser();
      const el = fill.current;
      if (!el) return;

      let peak = 0;
      if (node) {
        if (!buf || buf.length !== node.fftSize) buf = new Float32Array(node.fftSize);
        node.getFloatTimeDomainData(buf);
        for (const v of buf) peak = Math.max(peak, Math.abs(v));
      }
      // Langzaam laten zakken, anders flikkert de balk bij elke aanslag weg.
      held = Math.max(peak, held * 0.9);

      // Een logaritmische balk leest prettiger dan een lineaire: zacht spel is
      // anders bijna onzichtbaar.
      const db = held > 0 ? 20 * Math.log10(held) : -60;
      const filled = Math.max(0, Math.min(1, (db + 54) / 54));
      el.style.width = `${filled * 100}%`;
      el.style.background =
        db > -3 ? "var(--rust)" : db > -12 ? "var(--gold)" : "var(--sage-deep)";
    }
    tick();
    return () => cancelAnimationFrame(raf);
  }, [analyser]);

  return (
    <span
      className="relative block overflow-hidden rounded-full border border-[var(--ink-2)] bg-[var(--parch-deep)]"
      style={{ height }}
    >
      <span ref={fill} className="absolute inset-y-0 left-0" style={{ width: 0 }} />
      {/* Waar het te hard wordt. */}
      <span className="absolute inset-y-0 right-[8%] w-px bg-[var(--ink-2)] opacity-50" />
    </span>
  );
}
