"use client";

import { useState } from "react";
import { Key, keyLabel } from "@/lib/theory";
import { cagedBoxes, CagedShape } from "@/lib/caged";
import { NeckPov3D } from "./NeckPov3D";
import { useT } from "@/i18n/client";

const SHAPE_COLOR: Record<CagedShape, string> = {
  C: "#c2555f",
  A: "#6f9438",
  G: "#7a68ac",
  E: "#cf8329",
  D: "#3d7ba6",
};

/** De hals zoals je hem zelf ziet, met dezelfde keuzes als het platte overzicht. */
export function NeckPovPanel({ songKey }: { songKey: Key }) {
  const { t } = useT();
  const [shape, setShape] = useState<CagedShape | null>(null);
  const [penta, setPenta] = useState(true);
  const boxes = cagedBoxes(songKey);

  return (
    <div className="absolute inset-0">
      <NeckPov3D songKey={songKey} shape={shape} penta={penta} className="absolute inset-0" />

      <div className="absolute right-3 top-3 z-10 flex flex-wrap items-center justify-end gap-1.5">
        <button
          onClick={() => setShape(null)}
          className={`slot ${shape === null ? "slot-active" : ""} px-2.5 py-1 text-[11px] font-bold`}
        >
          {t.allShapes}
        </button>
        {boxes.map((b) => (
          <button
            key={b.shape}
            onClick={() => setShape(b.shape === shape ? null : b.shape)}
            className={`slot ${b.shape === shape ? "slot-active" : ""} w-[32px] py-1 text-[12px] font-extrabold`}
            style={{ color: SHAPE_COLOR[b.shape] }}
            title={`${b.shape} · ${b.from}-${b.to}`}
          >
            {b.shape}
          </button>
        ))}
        <button
          onClick={() => setPenta((v) => !v)}
          className={`slot ${penta ? "slot-active" : ""} px-2.5 py-1 text-[11px] font-bold`}
        >
          {penta ? t.pentatonic : t.wholeScale}
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-4 left-5 right-5 flex items-end justify-between gap-4">
        <p className="max-w-md text-[11.5px] leading-snug text-[var(--ink-2)]">{t.povHint}</p>
        <span className="shrink-0 text-[11px] text-[var(--ink-3)]">
          {keyLabel(songKey, t)} · {t.dragToTurn} · {t.scrollToZoom}
        </span>
      </div>
    </div>
  );
}
