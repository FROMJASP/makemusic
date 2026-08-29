"use client";

import { RefObject, useEffect, useRef } from "react";

/**
 * De golfvorm terwijl je speelt. Elke tekenbeurt komt er rechts een streepje bij
 * en schuift de rest naar links, zoals een band die langs de kop loopt. Het
 * tekenen gebeurt buiten React om: zestig keer per seconde de staat verzetten
 * zou de hele werkplek opnieuw laten renderen.
 */
export function Waveform({
  analyser,
  recording,
  height = 46,
}: {
  analyser: RefObject<AnalyserNode | null>;
  recording: boolean;
  height?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Per kolom de hoogste en de laagste uitslag; samen is dat de omtrek. */
  const peaks = useRef<{ hi: number; lo: number }[]>([]);
  const wasRecording = useRef(recording);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;

    const step = 2;
    let raf = 0;
    let width = 0;
    let buf: Float32Array<ArrayBuffer> | null = null;

    const style = getComputedStyle(el);
    const ink = style.getPropertyValue("--ink-3").trim() || "#8a8172";
    const rust = style.getPropertyValue("--rust").trim() || "#a5462f";
    const sage = style.getPropertyValue("--sage-deep").trim() || "#6d8560";
    const parch = style.getPropertyValue("--parch-deep").trim() || "#e8dfc8";

    function fit() {
      const el = canvas.current;
      if (!el) return;
      const dpr = Math.min(window.devicePixelRatio, 2);
      const rect = el.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      el.width = Math.round(width * dpr);
      el.height = Math.round(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Meer kolommen dan er passen heeft geen zin; die vallen toch links weg.
      const room = Math.ceil(width / step) + 2;
      if (peaks.current.length > room) peaks.current = peaks.current.slice(-room);
    }
    fit();
    // Opmeten bij het opzetten is niet genoeg: het blokje krijgt zijn breedte
    // pas als de opmaak rond is, en dan zou de band uitgerekt staan.
    const watch = new ResizeObserver(fit);
    watch.observe(el);

    function draw() {
      raf = requestAnimationFrame(draw);
      const node = analyser.current;

      if (node) {
        if (!buf || buf.length !== node.fftSize) buf = new Float32Array(node.fftSize);
        node.getFloatTimeDomainData(buf);
        let hi = 0;
        let lo = 0;
        for (const v of buf) {
          if (v > hi) hi = v;
          if (v < lo) lo = v;
        }
        peaks.current.push({ hi, lo });
      } else if (peaks.current.length) {
        // Losgekoppeld: de band loopt leeg in plaats van te bevriezen.
        peaks.current.push({ hi: 0, lo: 0 });
      }

      const room = Math.ceil(width / step) + 2;
      if (peaks.current.length > room) peaks.current.splice(0, peaks.current.length - room);

      const mid = height / 2;
      ctx!.clearRect(0, 0, width, height);
      ctx!.fillStyle = parch;
      ctx!.fillRect(0, 0, width, height);

      // De middenlijn, zodat een stil stuk ook iets te zien geeft.
      ctx!.fillStyle = ink;
      ctx!.globalAlpha = 0.35;
      ctx!.fillRect(0, Math.round(mid), width, 1);
      ctx!.globalAlpha = 1;

      ctx!.fillStyle = recording ? rust : sage;
      const columns = peaks.current;
      const startAt = width - columns.length * step;
      columns.forEach((p, i) => {
        const x = startAt + i * step;
        if (x + step < 0) return;
        const top = mid - p.hi * mid;
        const bottom = mid - p.lo * mid;
        // Altijd een haartje dik, anders is zacht spel helemaal onzichtbaar.
        ctx!.fillRect(x, top, step - 0.5, Math.max(1, bottom - top));
      });

      // Waar het te hard wordt: alles boven deze streep gaat vervormen.
      ctx!.fillStyle = rust;
      ctx!.globalAlpha = 0.3;
      ctx!.fillRect(0, mid - mid * 0.92, width, 1);
      ctx!.fillRect(0, mid + mid * 0.92, width, 1);
      ctx!.globalAlpha = 1;
    }
    draw();

    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
    };
  }, [analyser, recording, height]);

  // Een nieuwe opname begint met een schone band.
  useEffect(() => {
    if (recording && !wasRecording.current) peaks.current = [];
    wasRecording.current = recording;
  }, [recording]);

  return (
    <canvas
      ref={canvas}
      style={{ width: "100%", height }}
      className="block rounded-[4px] border border-[var(--ink-3)]"
      aria-hidden
    />
  );
}
