"use client";

import { useState } from "react";
import { keyPalette } from "@/lib/constraints";
import { Key, keyLabel, parseChord, baseNumeral } from "@/lib/theory";
import { triadShape, Inversion, INVERSION_LABELS } from "@/lib/fretboard";
import { TriadDiagram } from "./TriadDiagram";

const INVERSIONS: Inversion[] = [0, 1, 2];

/** Waar een trap voor dient. Dit is de les die in de akkoordnaam verstopt zit. */
function role(numeral: string): { name: string; color: string } {
  const n = baseNumeral(numeral).replace("°", "").toUpperCase();
  if (n === "I" || n === "VI" || n === "III") return { name: "rust", color: "var(--sage-deep)" };
  if (n === "IV" || n === "II") return { name: "onderweg", color: "var(--sky)" };
  return { name: "spanning", color: "var(--rust)" };
}

export function ChordPalette({ songKey }: { songKey: Key }) {
  const palette = keyPalette(songKey);
  const [picked, setPicked] = useState(0);
  const active = palette[picked] ?? palette[0];
  const chord = parseChord(active.symbol);
  const fn = role(active.numeral);

  return (
    <section className="mb-6">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="label">Voorraad in {keyLabel(songKey)}</h3>
        <span className="text-[12px] text-[var(--ink-3)]">sleep een kaartje in een maat</span>
      </div>

      <ol className="flex flex-wrap gap-2">
        {palette.map((p, i) => (
          <li key={p.numeral}>
            {/* Een div en geen button: Chrome start geen drag vanaf een button. */}
            <div
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/chord", p.symbol);
                e.dataTransfer.setData("text/plain", p.symbol);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onMouseEnter={() => setPicked(i)}
              onClick={() => setPicked(i)}
              className={`slot ${
                picked === i ? "slot-active" : ""
              } flex w-[62px] cursor-grab select-none flex-col items-center py-2 active:cursor-grabbing`}
            >
              <span className="pointer-events-none text-[10px] font-bold leading-none text-[var(--ink-3)]">
                {i + 1}
              </span>
              <span className="display pointer-events-none mt-1.5 text-[17px] leading-none">
                {p.symbol}
              </span>
              <span className="pointer-events-none mt-1.5 text-[11px] font-bold leading-none text-[var(--ink-2)]">
                {p.numeral}
              </span>
            </div>
          </li>
        ))}
      </ol>

      {/* Detailkaart van het gekozen akkoord, zoals de skill-uitleg in een spel. */}
      <div className="panel-soft mt-2.5 px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="display text-[18px] leading-none">{active.symbol}</span>
          <span className="text-[13px] font-bold text-[var(--ink-2)]">{active.numeral}</span>
          <span
            className="ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--parch-lit)]"
            style={{ background: fn.color }}
          >
            {fn.name}
          </span>
        </div>

        <hr className="dotted my-2.5" />

        <div className="flex flex-wrap gap-5">
          {chord &&
            INVERSIONS.map((inv) => {
              const shape = triadShape(chord, inv, "1-3", songKey);
              return (
                <div key={inv} className="flex flex-col items-center">
                  <TriadDiagram shape={shape} />
                  <span className="mt-1 text-[11px] leading-tight text-[var(--ink-2)]">
                    {INVERSION_LABELS[inv]}
                  </span>
                  <span className="text-[11px] leading-tight text-[var(--ink-3)]">
                    {shape ? shape.notes.join(" ") : "niet speelbaar"}
                  </span>
                </div>
              );
            })}
          <p className="max-w-[15rem] self-center text-[12.5px] leading-snug text-[var(--ink-2)]">
            Drie keer dezelfde drie noten op snaren 1 tot 3, alleen in een andere volgorde.
            De onderste noot bepaalt hoe zwaar het akkoord staat.
          </p>
        </div>
      </div>
    </section>
  );
}
