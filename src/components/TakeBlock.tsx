"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { Take } from "@/db/schema";
import { peaksFor, playTake, CompTransport } from "@/lib/comp";

/**
 * Eén opname op de tijdbalk: zijn golfvorm, een knop om hem los te horen, en
 * per maat een vakje om aan te tikken wat je houdt. Wat je aantikt is wat je
 * hoort als je het stuk afspeelt.
 */
export function TakeBlock({
  take,
  bars,
  barWidth,
  height,
  chosenBars,
  onPick,
  onNudge,
  onDelete,
}: {
  take: Take;
  /** Eerste maat en aantal maten dat deze opname beslaat. */
  bars: { from: number; count: number };
  barWidth: number;
  height: number;
  chosenBars: (bar: number) => boolean;
  onPick: (bar: number) => void;
  /** De opname wat vroeger of later leggen, in milliseconden. */
  onNudge: (offsetMs: number) => void;
  onDelete: () => void;
}) {
  const { t } = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  /** Staat het geluid op deze computer? Zo niet, dan valt er niets te horen. */
  const [here, setHere] = useState(true);
  const transport = useRef<CompTransport | null>(null);

  const width = bars.count * barWidth;

  // De golfvorm uit het bestand halen en tekenen. Eén keer per opname; daarna
  // ligt de omtrek klaar en kost hertekenen niets.
  useEffect(() => {
    let alive = true;
    const el = canvas.current;
    if (!el) return;

    const buckets = Math.max(20, Math.round(width / 2));
    void peaksFor(take.id, buckets).then(
      (peaks) => {
      if (!alive || !canvas.current) return;
      const c = canvas.current;
      const dpr = Math.min(window.devicePixelRatio, 2);
      c.width = Math.max(1, Math.round(width * dpr));
      c.height = Math.max(1, Math.round(height * dpr));
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Eén baan voor mono, twee voor stereo. Zo zie je aan het blokje zelf wat
      // je hebt opgenomen, in plaats van dat mono en stereo er hetzelfde uitzien.
      ctx.fillStyle = "#7a6a52";
      const lanes = peaks.length || 1;
      const laneH = height / lanes;
      peaks.forEach((row, lane) => {
        const mid = lane * laneH + laneH / 2;
        const step = width / row.length;
        row.forEach((peak, i) => {
          const half = (peak * laneH) / 2;
          ctx.fillRect(i * step, mid - half, Math.max(1, step - 0.4), Math.max(1, half * 2));
        });
      });
      // Een streepje tussen de twee kanalen, anders lijkt het één brede golf.
      if (lanes > 1) {
        ctx.globalAlpha = 0.25;
        for (let lane = 1; lane < lanes; lane++) ctx.fillRect(0, lane * laneH, width, 1);
        ctx.globalAlpha = 1;
      }
      },
      () => {
        // Opgenomen op een andere computer: de gegevens staan er, het geluid niet.
        if (alive) setHere(false);
      },
    );

    return () => {
      alive = false;
    };
  }, [take.id, width, height]);

  useEffect(() => () => transport.current?.stop(), []);

  async function toggle() {
    if (!here) return;
    if (transport.current) {
      transport.current.stop();
      transport.current = null;
      setPlaying(false);
      return;
    }
    setPlaying(true);
    transport.current = await playTake(take.id, () => {
      transport.current = null;
      setPlaying(false);
    });
  }

  return (
    <div
      className="group absolute overflow-hidden rounded-[5px] border border-[var(--ink-3)] bg-[var(--parch-lit)]"
      style={{ width: Math.max(width - 3, 40), height }}
    >
      <canvas
        ref={canvas}
        aria-hidden
        className="absolute left-0 top-0 opacity-70"
        style={{ width, height }}
      />

      {/* De maatvakjes liggen bovenop de golfvorm; aantikken is kiezen. */}
      <div className="absolute inset-0 flex">
        {Array.from({ length: bars.count }, (_, i) => {
          const bar = bars.from + i;
          const chosen = chosenBars(bar);
          return (
            <button
              key={bar}
              onClick={() => onPick(bar)}
              title={t.takeBars(bar + 1, bar + 1)}
              className={`shrink-0 border-r border-[var(--ink-3)] ${
                chosen
                  ? "bg-[color-mix(in_srgb,var(--sage-deep)_55%,transparent)]"
                  : "hover:bg-[color-mix(in_srgb,var(--sage)_45%,transparent)]"
              }`}
              style={{ width: barWidth }}
            />
          );
        })}
      </div>

      <span className="pointer-events-none absolute left-1.5 top-0 text-[10px] font-bold leading-tight text-[var(--ink-2)]">
        {take.name}
        {!here && <span className="ml-1.5 text-[var(--rust)]">{t.takeElsewhere}</span>}
      </span>

      {/* Ligt de opname er net naast, dan schuif je hem hier bij. De schatting
          van de vertraging is een schatting; je oren zijn preciezer. */}
      <span className="absolute bottom-0 right-1 flex items-center gap-1 text-[9px] font-bold text-[var(--ink-3)] opacity-0 transition group-hover:opacity-100">
        <button onClick={() => onNudge(take.offsetMs - 10)} title={t.nudgeLater}>
          ◀
        </button>
        <span className="tabular-nums" title={t.nudgeHint}>
          {take.offsetMs} ms
        </span>
        <button onClick={() => onNudge(take.offsetMs + 10)} title={t.nudgeEarlier}>
          ▶
        </button>
      </span>

      <span className="absolute right-1 top-0 flex items-center gap-1.5 opacity-0 transition group-hover:opacity-100">
        <button
          onClick={toggle}
          title={here ? t.playTake : t.takeElsewhereHint}
          className={`text-[11px] font-bold leading-tight text-[var(--ink-2)] hover:text-[var(--ink)] ${
            here ? "" : "opacity-40"
          }`}
        >
          {playing ? "■" : "▶"}
        </button>
        <button
          onClick={onDelete}
          title={t.deleteTake}
          className="text-[12px] leading-tight text-[var(--ink-3)] hover:text-[var(--rust)]"
        >
          ×
        </button>
      </span>
    </div>
  );
}
