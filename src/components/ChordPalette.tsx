"use client";

import { useState } from "react";
import { keyPalette } from "@/lib/constraints";
import { Key, keyLabel } from "@/lib/theory";
import { VoicingCard } from "./VoicingCard";

/** De zeven akkoorden van de toonsoort, sleepbaar naar een maat. */
export function ChordPalette({ songKey }: { songKey: Key }) {
  const palette = keyPalette(songKey);
  const [hover, setHover] = useState<number | null>(null);

  return (
    <div className="sticky top-0 z-20 -mx-2 rounded-lg border border-stone-800 bg-stone-950/95 px-3 py-3 backdrop-blur">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-stone-500">
          Akkoorden in {keyLabel(songKey)}
        </span>
        <span className="text-[11px] text-stone-600">
          sleep naar een maat, hover voor de grepen
        </span>
      </div>
      <ol className="flex flex-wrap gap-1.5">
        {palette.map((p, i) => (
          <li
            key={p.numeral}
            className="relative"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            {/* Een div en geen button: Chrome start geen drag vanaf een button. */}
            <div
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/chord", p.symbol);
                e.dataTransfer.setData("text/plain", p.symbol);
                e.dataTransfer.effectAllowed = "copy";
              }}
              className="flex w-[62px] cursor-grab select-none flex-col items-center rounded-md border border-stone-800 bg-stone-900 py-1.5 transition hover:border-stone-600 hover:bg-stone-800 active:cursor-grabbing"
            >
              <span className="pointer-events-none text-[10px] leading-none text-stone-600">
                {i + 1}
              </span>
              <span className="pointer-events-none mt-1 text-sm leading-none text-stone-100">
                {p.symbol}
              </span>
              <span className="pointer-events-none mt-1 text-[10px] leading-none text-stone-500">
                {p.numeral}
              </span>
            </div>
            {hover === i && (
              <div className="absolute left-0 top-full z-30 pt-2">
                <VoicingCard symbol={p.symbol} songKey={songKey} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
