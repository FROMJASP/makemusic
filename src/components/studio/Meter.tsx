"use client";

import { useEffect, useRef } from "react";

/** Waar de meter loopt, in dB: van stil tot iets boven nul. */
const FLOOR = -60;
const CEIL = 6;
/** Zakken gaat met een vaste snelheid, zoals een digitale piekmeter (dB per seconde). */
const RELEASE_DB_S = 24;
/** De pieklijn blijft zo lang staan en zakt dan langzamer dan de balk. */
const HOLD_MS = 1500;
const PEAK_FALL_DB_S = 12;

/** Plek op de meter (0 tot 1) voor een niveau in dB: bovenin wat ruimer, zoals in Pro Tools. */
export function meterPos(db: number): number {
  const x = Math.max(0, Math.min(1, (db - FLOOR) / (CEIL - FLOOR)));
  return Math.pow(x, 1.6);
}

/**
 * Een staande meter zoals in Pro Tools. Leest elk beeld zelf de bron uit en
 * schrijft rechtstreeks in de opmaak, buiten React om. Omhoog meteen, omlaag met
 * een vaste snelheid per seconde (dus even rustig bij 60 en bij 144 beelden), een
 * pieklijn die even blijft hangen, en een cliplampje bovenin dat aan blijft tot
 * je erop klikt. Het cijfer is de hoogste piek van de laatste twee seconden.
 * Twee bronnen geeft twee balken naast elkaar (links en rechts).
 */
export function Meter({ sources, className = "" }: { sources: () => (AnalyserNode | null)[]; className?: string }) {
  const covers = useRef<(HTMLSpanElement | null)[]>([]);
  const peaks = useRef<(HTMLSpanElement | null)[]>([]);
  const clips = useRef<(HTMLSpanElement | null)[]>([]);
  const readout = useRef<HTMLSpanElement>(null);
  const src = useRef(sources);
  useEffect(() => {
    src.current = sources;
  });
  const count = sources().length;

  useEffect(() => {
    let raf = 0;
    let buf: Float32Array<ArrayBuffer> | null = null;
    const level: number[] = []; // dB, met ballistiek
    const peak: number[] = []; // dB van de pieklijn
    const peakAt: number[] = [];
    const clipped: boolean[] = [];
    let top = 0;
    let topAt = 0;
    let shown = "";
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const nodes = src.current();
      let loudest = 0;
      nodes.forEach((node, i) => {
        let p = 0;
        if (node) {
          if (!buf || buf.length !== node.fftSize) buf = new Float32Array(node.fftSize);
          node.getFloatTimeDomainData(buf);
          for (const v of buf) p = Math.max(p, Math.abs(v));
        }
        loudest = Math.max(loudest, p);
        const db = p > 0 ? 20 * Math.log10(p) : FLOOR;
        const cur = level[i] ?? FLOOR;
        level[i] = db >= cur ? db : Math.max(db, cur - RELEASE_DB_S * dt);
        if (level[i] >= (peak[i] ?? FLOOR)) {
          peak[i] = level[i];
          peakAt[i] = now;
        } else if (now - (peakAt[i] ?? 0) > HOLD_MS) {
          peak[i] = Math.max(level[i], (peak[i] ?? FLOOR) - PEAK_FALL_DB_S * dt);
        }
        if (db >= 0 && !clipped[i]) {
          clipped[i] = true;
          clips.current[i]?.classList.add("on");
        }
        const c = covers.current[i];
        if (c) c.style.transform = `scaleY(${1 - meterPos(level[i])})`;
        const pk = peaks.current[i];
        if (pk) {
          const at = meterPos(peak[i]);
          pk.style.bottom = `${at * 100}%`;
          pk.style.opacity = peak[i] > FLOOR + 1 ? "1" : "0";
        }
      });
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
    raf = requestAnimationFrame(tick);
    // Klik op het lampje: weer uit.
    const reset = () => clips.current.forEach((el, i) => {
      clipped[i] = false;
      el?.classList.remove("on");
    });
    const host = clips.current[0]?.closest(".meter");
    host?.addEventListener("click", reset);
    return () => {
      cancelAnimationFrame(raf);
      host?.removeEventListener("click", reset);
    };
  }, [count]);

  return (
    <div className={`meter ${className}`}>
      <div className="bars">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className="bar">
            <span className="fill" />
            <span className="cover" ref={(el) => void (covers.current[i] = el)} />
            <span className="peak" ref={(el) => void (peaks.current[i] = el)} />
            <span className="clip" ref={(el) => void (clips.current[i] = el)} />
          </span>
        ))}
      </div>
      <span className="pk num" ref={readout} />
    </div>
  );
}
