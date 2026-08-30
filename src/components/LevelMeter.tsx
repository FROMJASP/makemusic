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
  const readout = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    let buf: Float32Array<ArrayBuffer> | null = null;
    let held = 0;
    /** De hoogste uitslag, die blijft even hangen zodat je hem kunt aflezen. */
    let top = 0;
    let topAt = 0;
    let shown = "";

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

      // De piek blijft twee seconden staan; anders is hij weg voor je hem leest.
      const now = performance.now();
      if (peak > top || now - topAt > 2000) {
        top = peak;
        topAt = now;
      }
      const topDb = top > 0 ? Math.round(20 * Math.log10(top)) : null;
      const label = topDb === null ? "–" : `${topDb} dB`;
      if (readout.current && label !== shown) {
        shown = label;
        readout.current.textContent = label;
        // Boven nul gaat het vervormen; dan hoort het cijfer op te vallen.
        readout.current.style.color =
          topDb !== null && topDb >= 0 ? "var(--rust)" : "var(--ink-3)";
      }
    }
    tick();
    return () => cancelAnimationFrame(raf);
  }, [analyser]);

  return (
    <span className="flex items-center gap-1.5">
      <span
        className="relative block flex-1 overflow-hidden rounded-full border border-[var(--ink-2)] bg-[var(--parch-deep)]"
        style={{ height }}
      >
        <span ref={fill} className="absolute inset-y-0 left-0" style={{ width: 0 }} />
        {/* Waar het te hard wordt. */}
        <span className="absolute inset-y-0 right-[8%] w-px bg-[var(--ink-2)] opacity-50" />
      </span>
      {/* De hoogste uitslag in cijfers, zodat je weet hoeveel erbij moet. */}
      <span
        ref={readout}
        className="w-[3.1rem] shrink-0 text-right text-[10px] font-bold tabular-nums text-[var(--ink-3)]"
      >
        –
      </span>
    </span>
  );
}
