"use client";

import { useState } from "react";
import { keyPalette } from "@/lib/constraints";
import { Key, keyLabel, parseChord, baseNumeral } from "@/lib/theory";
import { triadShape, Inversion } from "@/lib/fretboard";
import { voicingsFor, voicingNotes } from "@/lib/chords";
import { TriadDiagram } from "./TriadDiagram";
import { ChordDiagram } from "./ChordDiagram";
import { useT } from "@/i18n/client";

const INVERSIONS: Inversion[] = [0, 1, 2];

/** Waar een trap voor dient. Dit is de les die in de akkoordnaam verstopt zit. */
function role(numeral: string): "rest" | "moving" | "tension" {
  const n = baseNumeral(numeral).replace("°", "").toUpperCase();
  if (n === "I" || n === "VI" || n === "III") return "rest";
  if (n === "IV" || n === "II") return "moving";
  return "tension";
}

const ROLE_COLOR = {
  rest: "var(--sage-deep)",
  moving: "var(--sky)",
  tension: "var(--rust)",
} as const;

export function ChordPalette({ songKey }: { songKey: Key }) {
  const { t } = useT();
  const palette = keyPalette(songKey);
  const [picked, setPicked] = useState(0);

  const active = palette[picked] ?? palette[0];
  const chord = parseChord(active.symbol);
  const kind = role(active.numeral);
  const voicings = chord ? voicingsFor(chord, songKey) : [];
  const inversionLabels = [t.rootPosition, t.firstInversion, t.secondInversion];

  return (
    <section className="mb-6">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="label">{t.supply(keyLabel(songKey, t))}</h3>
        <span className="text-[12px] text-[var(--ink-3)]">{t.dragHint}</span>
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
          <span className="display text-[19px] leading-none">{active.symbol}</span>
          <span className="text-[13px] font-bold text-[var(--ink-2)]">{active.numeral}</span>
          <span
            className="ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--parch-lit)]"
            style={{ background: ROLE_COLOR[kind] }}
          >
            {kind === "rest" ? t.roleRest : kind === "moving" ? t.roleMoving : t.roleTension}
          </span>
        </div>

        <hr className="dotted my-2.5" />

        {voicings.length > 0 && (
          <>
            <h4 className="label mb-1">{t.fullShapes}</h4>
            <div className="flex flex-wrap items-start gap-4">
              {voicings.map((v, i) => (
                <div key={i} className="flex flex-col items-center">
                  <ChordDiagram voicing={v} />
                  <span className="text-[11px] font-bold leading-tight text-[var(--ink-2)]">
                    {t.shapeNames[v.shape] ?? v.shape}
                  </span>
                  <span className="text-[10.5px] leading-tight text-[var(--ink-3)]">
                    {t.voices(v.voices)} · {voicingNotes(v, songKey).join(" ")}
                  </span>
                  {v.partial && (
                    <span className="max-w-[120px] text-center text-[10px] leading-tight text-[var(--rust)]">
                      {t.partialShape}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <hr className="dotted my-2.5" />
          </>
        )}

        <h4 className="label mb-1">{t.triadsOnStrings("1-3")}</h4>
        <div className="flex flex-wrap items-center gap-5">
          {chord &&
            INVERSIONS.map((inv) => {
              const shape = triadShape(chord, inv, "1-3", songKey);
              return (
                <div key={inv} className="flex flex-col items-center">
                  <TriadDiagram shape={shape} />
                  <span className="mt-1 text-[11px] leading-tight text-[var(--ink-2)]">
                    {inversionLabels[inv]}
                  </span>
                  <span className="text-[11px] leading-tight text-[var(--ink-3)]">
                    {shape ? shape.notes.join(" ") : t.notPlayable}
                  </span>
                </div>
              );
            })}
          <p className="max-w-[16rem] text-[12.5px] leading-snug text-[var(--ink-2)]">
            {t.roleHint}
          </p>
        </div>
      </div>
    </section>
  );
}
