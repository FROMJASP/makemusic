"use client";

import { useState } from "react";
import { Key, keyLabel } from "@/lib/theory";
import { cagedBoxes, fretboardNotes, CagedShape, FRETS } from "@/lib/caged";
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
  const [asDegree, setAsDegree] = useState(false);

  const boxes = cagedBoxes(songKey);
  const active = shape ? boxes.find((b) => b.shape === shape) : null;
  const notes = fretboardNotes(songKey).filter((n) => n.degree !== null);

  const padL = 34;
  const bandTop = 54; // ruimte voor de letters boven de hals
  const cellW = 46;
  const cellH = 30;
  const w = padL + (FRETS + 1) * cellW + 14;
  const h = bandTop + 6 * cellH + 30;

  const x = (fret: number) => padL + fret * cellW + cellW / 2;
  const y = (string: number) => bandTop + (6 - string) * cellH + cellH / 2;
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
            onClick={() => setAsDegree((v) => !v)}
            className="slot px-2.5 py-1 text-[11px] font-bold"
          >
            {t.showAs}: {asDegree ? t.degreeLabel : t.noteLabel}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
        <svg width={w} height={h} className="block">
          {/* De banden, met de letter van de vorm erboven */}
          {boxes.map((b, bi) => {
            const dim = active && active.shape !== b.shape;
            const left = bandX(Math.max(0, b.from));
            const right = bandX(Math.min(FRETS + 1, b.to + 1));
            // De volgende band wordt eroverheen getekend, dus de letter hoort
            // boven het stuk dat zichtbaar blijft.
            const next = boxes[bi + 1];
            const visibleRight = next && !active ? bandX(Math.min(next.from, b.to + 1)) : right;
            const mid = (left + visibleRight) / 2;
            return (
              <g key={b.shape} opacity={dim ? 0.14 : 1}>
                <rect
                  x={left}
                  y={bandTop - 4}
                  width={right - left}
                  height={6 * cellH + 8}
                  fill={SHAPE_BAND[b.shape]}
                  rx={7}
                />
                <rect
                  x={left}
                  y={bandTop - 4}
                  width={right - left}
                  height={4}
                  fill={SHAPE_COLOR[b.shape]}
                  rx={2}
                />
                <text
                  x={mid}
                  y={26}
                  fontSize={24}
                  textAnchor="middle"
                  fontFamily="var(--font-display)"
                  fontWeight="600"
                  fill="var(--ink)"
                  className="cursor-pointer"
                  onClick={() => setShape(b.shape === shape ? null : b.shape)}
                >
                  {b.shape}
                </text>
                <line
                  x1={mid - 15}
                  y1={33}
                  x2={mid + 15}
                  y2={33}
                  stroke={SHAPE_COLOR[b.shape]}
                  strokeWidth={2.6}
                  strokeLinecap="round"
                />
                <text x={mid} y={45} fontSize={9.5} textAnchor="middle" fontWeight="700" fill="var(--ink-3)">
                  {t.shapeWord}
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
          {["E", "B", "G", "D", "A", "E"].map((n, i) => (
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

          {/* Noten: grondtonen als donker blokje, de rest als witte cirkel */}
          {notes.map((n, i) => {
            if (active && (n.fret < active.from || n.fret > active.to)) return null;
            const cx = x(n.fret);
            const cy = y(n.string);
            const label = asDegree ? String(n.degree) : n.name;

            if (n.isRoot) {
              return (
                <g key={i}>
                  <rect x={cx - 10} y={cy - 9} width={20} height={18} rx={3.5} fill="var(--ink)" />
                  <text
                    x={cx}
                    y={cy + 4}
                    fontSize={10.5}
                    textAnchor="middle"
                    fontWeight="800"
                    fill="var(--parch-lit)"
                  >
                    {label}
                  </text>
                </g>
              );
            }
            return (
              <g key={i}>
                <circle cx={cx} cy={cy} r={9.5} fill="var(--parch-lit)" stroke="var(--ink)" strokeWidth={1.2} />
                <text x={cx} y={cy + 3.6} fontSize={9.5} textAnchor="middle" fontWeight="700" fill="var(--ink)">
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <p className="max-w-3xl text-[11.5px] leading-snug text-[var(--ink-2)]">{t.cagedHint}</p>
    </div>
  );
}
