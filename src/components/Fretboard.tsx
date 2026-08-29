"use client";

import { useState } from "react";
import { Key, keyLabel } from "@/lib/theory";
import {
  cagedBoxes,
  fretboardNotes,
  stringRow,
  STRING_NAMES_TOP_DOWN,
  CagedShape,
  FRETS,
} from "@/lib/caged";
import { useT } from "@/i18n/client";

const MARKERS = [3, 5, 7, 9, 15];
const DOUBLE = [12];

/**
 * Elke vorm zijn eigen kleur. Twee tinten per vorm: een verzadigde voor de
 * letter en het streepje, en een lichte voor de band zelf. De banden worden
 * dekkend getekend, niet half doorzichtig: anders mengt elke overlap tot een
 * nieuwe kleur en zie je er negen in plaats van vijf.
 */
const SHAPE_COLOR: Record<CagedShape, string> = {
  C: "#c2555f",
  A: "#6f9438",
  G: "#7a68ac",
  E: "#cf8329",
  D: "#3d7ba6",
};

const SHAPE_BAND: Record<CagedShape, string> = {
  C: "#f0cfcd",
  A: "#d3e2ae",
  G: "#d6cdeb",
  E: "#f6dcb2",
  D: "#c6dcec",
};

/**
 * De hele hals in één beeld, met de vijf CAGED-vormen als gekleurde banden die
 * elkaar overlappen. Klik een letter om alleen die positie over te houden.
 */
export function Fretboard({ songKey }: { songKey: Key }) {
  const { t } = useT();
  const [shape, setShape] = useState<CagedShape | null>(null);
  const [display, setDisplay] = useState<"note" | "degree" | "both">("both");
  const [penta, setPenta] = useState(true);

  // Pentatonisch laat de vierde en de zevende trap weg. In mineur zijn dat
  // dezelfde twee noten, maar dan geteld vanaf de mineur-grondtoon.
  const PENTA_MAJOR = [1, 2, 3, 5, 6];
  const PENTA_MINOR = [1, 3, 4, 5, 7];

  const boxes = cagedBoxes(songKey);
  const active = shape ? boxes.find((b) => b.shape === shape) : null;
  const allowed = penta ? (songKey.mode === "major" ? PENTA_MAJOR : PENTA_MINOR) : [1, 2, 3, 4, 5, 6, 7];
  const notes = fretboardNotes(songKey).filter((n) => n.degree !== null && allowed.includes(n.degree));

  const padL = 34;
  const bandTop = 80; // ruimte voor de twee rijen balken boven de hals
  const cellW = 52;
  const cellH = 34;
  const w = padL + (FRETS + 1) * cellW + 14;
  const h = bandTop + 6 * cellH + 30;

  const x = (fret: number) => padL + fret * cellW + cellW / 2;
  const y = (string: number) => bandTop + stringRow(string) * cellH + cellH / 2;
  const bandX = (fret: number) => padL + fret * cellW;

  return (
    <div className="flex h-full flex-col gap-3 p-4 pl-[8.5rem]">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="label">
          {t.fretboard} · {keyLabel(songKey, t)}
        </h3>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setShape(null)}
            className={`slot ${shape === null ? "slot-active" : ""} px-2.5 py-1 text-[11px] font-bold`}
          >
            {t.allShapes}
          </button>
          <button
            onClick={() => setPenta((v) => !v)}
            className={`slot ${penta ? "slot-active" : ""} px-2.5 py-1 text-[11px] font-bold`}
          >
            {penta ? t.pentatonic : t.wholeScale}
          </button>
          <button
            onClick={() =>
              setDisplay((v) => (v === "both" ? "note" : v === "note" ? "degree" : "both"))
            }
            className="slot px-2.5 py-1 text-[11px] font-bold"
          >
            {t.showAs}: {display === "both" ? t.bothLabel : display === "note" ? t.noteLabel : t.degreeLabel}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
        <svg width={w} height={h} className="block">
          {/* Balken boven de hals. Twee rijen, zodat overlappende vormen elkaar
              niet overschilderen en elke vorm zijn volle breedte houdt. */}
          {boxes.map((b, bi) => {
            const dim = active && active.shape !== b.shape;
            const left = bandX(Math.max(0, b.from));
            const right = bandX(Math.min(FRETS + 1, b.to + 1));
            const mid = (left + right) / 2;
            const row = bi % 2;
            const barY = 34 + row * 26;
            return (
              <g key={b.shape} opacity={dim ? 0.2 : 1}>
                <rect
                  x={left + 2}
                  y={barY}
                  width={right - left - 4}
                  height={7}
                  rx={3.5}
                  fill={SHAPE_COLOR[b.shape]}
                  className="cursor-pointer"
                  onClick={() => setShape(b.shape === shape ? null : b.shape)}
                />
                <text
                  x={mid}
                  y={barY - 5}
                  fontSize={15}
                  textAnchor="middle"
                  fontFamily="var(--font-display)"
                  fontWeight="600"
                  fill={SHAPE_COLOR[b.shape]}
                  className="cursor-pointer"
                  onClick={() => setShape(b.shape === shape ? null : b.shape)}
                >
                  {b.shape}
                </text>
              </g>
            );
          })}

          {/* Positiemarkeringen */}
          {MARKERS.concat(DOUBLE).map((f) =>
            f <= FRETS ? (
              <g key={f} opacity={0.5}>
                {DOUBLE.includes(f) ? (
                  <>
                    <circle cx={x(f)} cy={bandTop + cellH * 1.5} r={4} fill="var(--ink-3)" />
                    <circle cx={x(f)} cy={bandTop + cellH * 4.5} r={4} fill="var(--ink-3)" />
                  </>
                ) : (
                  <circle cx={x(f)} cy={bandTop + cellH * 3} r={4} fill="var(--ink-3)" />
                )}
              </g>
            ) : null,
          )}

          {/* Frets en snaren */}
          {Array.from({ length: FRETS + 2 }, (_, f) => (
            <line
              key={f}
              x1={bandX(f)}
              y1={bandTop}
              x2={bandX(f)}
              y2={bandTop + 6 * cellH}
              stroke="var(--ink-2)"
              strokeWidth={f === 1 ? 3.5 : 0.9}
            />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <line
              key={i}
              x1={padL}
              y1={bandTop + i * cellH + cellH / 2}
              x2={padL + (FRETS + 1) * cellW}
              y2={bandTop + i * cellH + cellH / 2}
              stroke="var(--ink-2)"
              strokeWidth={0.6 + (5 - i) * 0.2}
            />
          ))}

          {/* Fretnummers en snaarnamen */}
          {Array.from({ length: FRETS + 1 }, (_, f) => (
            <text
              key={f}
              x={x(f)}
              y={bandTop + 6 * cellH + 18}
              fontSize={10}
              textAnchor="middle"
              fontWeight="700"
              fill="var(--ink-3)"
            >
              {f === 0 ? "0" : f}
            </text>
          ))}
          {STRING_NAMES_TOP_DOWN.map((n, i) => (
            <text
              key={i}
              x={padL - 12}
              y={bandTop + i * cellH + cellH / 2 + 4}
              fontSize={10}
              textAnchor="end"
              fontWeight="700"
              fill="var(--ink-3)"
            >
              {n}
            </text>
          ))}

          {/* Noten: witte cirkel met een ring in de kleur van de vorm, zodat de
              naam leesbaar blijft. Twee vormen betekent een tweekleurige ring. */}
          {notes.map((n, i) => {
            const inShapes = boxes.filter((b) => n.fret >= b.from && n.fret <= b.to);
            const shown = active ? inShapes.filter((b) => b.shape === active.shape) : inShapes;
            if (active && shown.length === 0) return null;

            const cx = x(n.fret);
            const cy = y(n.string);
            const r = 12;
            const colors = shown.map((b) => SHAPE_COLOR[b.shape]);
            const faded = colors.length === 0;
            const label = display === "degree" ? String(n.degree) : n.name;

            return (
              <g key={i} opacity={faded ? 0.32 : 1}>
                {n.isRoot ? (
                  <rect x={cx - r} y={cy - r + 1} width={r * 2} height={r * 2 - 2} rx={4} fill="var(--ink)" />
                ) : (
                  <circle cx={cx} cy={cy} r={r} fill="var(--parch-lit)" />
                )}

                {/* De ring: één kleur, of twee halve bogen bij een gedeelde noot */}
                {colors.length <= 1 ? (
                  n.isRoot ? (
                    <rect
                      x={cx - r}
                      y={cy - r + 1}
                      width={r * 2}
                      height={r * 2 - 2}
                      rx={4}
                      fill="none"
                      stroke={colors[0] ?? "var(--ink-3)"}
                      strokeWidth={2.6}
                    />
                  ) : (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill="none"
                      stroke={colors[0] ?? "var(--ink-3)"}
                      strokeWidth={2.6}
                    />
                  )
                ) : (
                  <>
                    <path
                      d={`M${cx} ${cy - r} A${r} ${r} 0 0 0 ${cx} ${cy + r}`}
                      fill="none"
                      stroke={colors[0]}
                      strokeWidth={2.8}
                    />
                    <path
                      d={`M${cx} ${cy - r} A${r} ${r} 0 0 1 ${cx} ${cy + r}`}
                      fill="none"
                      stroke={colors[1]}
                      strokeWidth={2.8}
                    />
                  </>
                )}

                <text
                  x={cx}
                  y={cy + 4}
                  fontSize={11}
                  textAnchor="middle"
                  fontWeight="800"
                  fill={n.isRoot ? "var(--parch-lit)" : "var(--ink)"}
                >
                  {label}
                </text>

                {/* Het trapnummer als klein schildje, zodat je ziet dat D de
                    tweede noot is zonder dat je de naam kwijtraakt. */}
                {display === "both" && !faded && (
                  <>
                    <circle
                      cx={cx + r - 2}
                      cy={cy - r + 2}
                      r={7}
                      fill={colors[0] ?? "var(--ink-3)"}
                      stroke="var(--parch-lit)"
                      strokeWidth={1.4}
                    />
                    <text
                      x={cx + r - 2}
                      y={cy - r + 5.4}
                      fontSize={8.5}
                      textAnchor="middle"
                      fontWeight="800"
                      fill="var(--parch-lit)"
                    >
                      {n.degree}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="max-w-3xl text-[11.5px] leading-snug text-[var(--ink-2)]">
        {t.cagedHint}
        {penta ? " " + t.pentaHint : ""}
      </p>
    </div>
  );
}
