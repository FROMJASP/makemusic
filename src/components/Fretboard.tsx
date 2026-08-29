"use client";

import { useState } from "react";
import { Key, keyLabel } from "@/lib/theory";
import { cagedBoxes, fretboardNotes, CagedShape, FRETS } from "@/lib/caged";
import { useT } from "@/i18n/client";

const MARKERS = [3, 5, 7, 9, 15];
const DOUBLE = [12];

/**
 * De hele hals in één beeld. Standaard alle noten van de toonsoort; kies een
 * CAGED-vorm en alles buiten die positie valt weg.
 */
export function Fretboard({ songKey }: { songKey: Key }) {
  const { t } = useT();
  const [shape, setShape] = useState<CagedShape | null>(null);
  const [asDegree, setAsDegree] = useState(true);

  const boxes = cagedBoxes(songKey);
  const active = shape ? boxes.find((b) => b.shape === shape) : null;
  const notes = fretboardNotes(songKey).filter((n) => n.degree !== null);

  const padL = 30;
  const padT = 26;
  const cellW = 54;
  const cellH = 32;
  const w = padL + (FRETS + 1) * cellW + 18;
  const h = padT + 6 * cellH + 26;

  const x = (fret: number) => padL + fret * cellW + cellW / 2;
  const y = (string: number) => padT + (6 - string) * cellH + cellH / 2;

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
            {t.wholeKey}
          </button>
          {boxes.map((b) => (
            <button
              key={b.shape}
              onClick={() => setShape(b.shape === shape ? null : b.shape)}
              className={`slot ${b.shape === shape ? "slot-active" : ""} w-[34px] py-1 text-[12px] font-extrabold`}
              title={`${b.shape}-vorm · ${b.from}-${b.to}`}
            >
              {b.shape}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-[var(--line,var(--ink-3))] opacity-40" />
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
          {/* Positiemarkeringen in het hout */}
          {MARKERS.concat(DOUBLE).map((f) =>
            f <= FRETS ? (
              <g key={f}>
                {DOUBLE.includes(f) ? (
                  <>
                    <circle cx={x(f)} cy={padT + cellH * 1.5} r={5} fill="var(--parch-deep)" />
                    <circle cx={x(f)} cy={padT + cellH * 4.5} r={5} fill="var(--parch-deep)" />
                  </>
                ) : (
                  <circle cx={x(f)} cy={padT + cellH * 3} r={5} fill="var(--parch-deep)" />
                )}
              </g>
            ) : null,
          )}

          {/* Het venster van de gekozen CAGED-vorm */}
          {active && (
            <rect
              x={padL + active.from * cellW}
              y={padT - 6}
              width={(active.to - active.from + 1) * cellW}
              height={6 * cellH + 12}
              fill="color-mix(in srgb, var(--sage) 34%, transparent)"
              stroke="var(--sage-deep)"
              strokeWidth={1.5}
              rx={8}
            />
          )}

          {/* Frets en snaren */}
          {Array.from({ length: FRETS + 2 }, (_, f) => (
            <line
              key={f}
              x1={padL + f * cellW}
              y1={padT}
              x2={padL + f * cellW}
              y2={padT + 6 * cellH}
              stroke="var(--ink-2)"
              strokeWidth={f === 1 ? 3.5 : 1}
            />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <line
              key={i}
              x1={padL}
              y1={padT + i * cellH + cellH / 2}
              x2={padL + (FRETS + 1) * cellW}
              y2={padT + i * cellH + cellH / 2}
              stroke="var(--ink-2)"
              strokeWidth={0.6 + (5 - i) * 0.22}
            />
          ))}

          {/* Fretnummers */}
          {Array.from({ length: FRETS + 1 }, (_, f) => (
            <text
              key={f}
              x={x(f)}
              y={padT + 6 * cellH + 16}
              fontSize={10}
              textAnchor="middle"
              fontWeight="700"
              fill="var(--ink-3)"
            >
              {f}
            </text>
          ))}

          {/* Snaarnamen */}
          {["E", "B", "G", "D", "A", "E"].map((n, i) => (
            <text
              key={i}
              x={padL - 10}
              y={padT + i * cellH + cellH / 2 + 4}
              fontSize={10}
              textAnchor="end"
              fontWeight="700"
              fill="var(--ink-3)"
            >
              {n}
            </text>
          ))}

          {/* De noten */}
          {notes.map((n, i) => {
            const inBox = !active || (n.fret >= active.from && n.fret <= active.to);
            if (active && !inBox) return null;
            const isBoxRoot =
              active && n.isRoot && n.fret === active.rootFret && n.string === active.rootString;
            const fill = n.isRoot
              ? "var(--rust)"
              : n.inTonic
                ? "var(--sage-deep)"
                : "var(--parch-lit)";
            const text = n.isRoot || n.inTonic ? "var(--parch-lit)" : "var(--ink-2)";
            return (
              <g key={i} opacity={active && !n.inTonic ? 0.55 : 1}>
                <circle
                  cx={x(n.fret)}
                  cy={y(n.string)}
                  r={isBoxRoot ? 11 : 9.5}
                  fill={fill}
                  stroke="var(--ink)"
                  strokeWidth={isBoxRoot ? 2 : 1.1}
                />
                <text
                  x={x(n.fret)}
                  y={y(n.string) + 3.4}
                  fontSize={asDegree ? 10 : 9}
                  textAnchor="middle"
                  fontWeight="800"
                  fill={text}
                >
                  {asDegree ? n.degree : n.name}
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
