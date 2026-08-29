"use client";

import { Voicing } from "@/lib/chords";

const STRING_LABELS = ["E", "A", "D", "G", "B", "E"];

/**
 * Akkoordgreep zoals in een lesboek: kruisjes en nulletjes boven, vingers in de
 * stippen, snaarnamen eronder. Vier vakjes, met het beginfret links als de greep
 * hoger op de hals ligt.
 */
export function ChordDiagram({ voicing, size = 1 }: { voicing: Voicing; size?: number }) {
  const played = voicing.frets.filter((f): f is number => f !== null && f > 0);
  const min = played.length ? Math.min(...played) : 1;
  const max = played.length ? Math.max(...played) : 4;
  const start = max <= 4 ? 1 : min;
  const rows = 4;

  const cell = 17 * size;
  const w = cell * 5;
  const h = cell * rows;
  const padL = 14 * size;
  const padT = 15 * size;
  const padB = 14 * size;

  const x = (i: number) => padL + i * cell;
  const y = (row: number) => padT + row * cell;

  return (
    <svg
      width={w + padL + 8 * size}
      height={h + padT + padB}
      viewBox={`0 0 ${w + padL + 8 * size} ${h + padT + padB}`}
      aria-hidden
    >
      {/* Vakjes */}
      <rect
        x={padL}
        y={padT}
        width={w}
        height={h}
        fill="var(--parch-deep)"
        opacity="0.55"
        rx={2}
      />
      {Array.from({ length: 6 }, (_, i) => (
        <line key={i} x1={x(i)} y1={padT} x2={x(i)} y2={padT + h} stroke="var(--ink)" strokeWidth={1} />
      ))}
      {Array.from({ length: rows + 1 }, (_, r) => (
        <line
          key={r}
          x1={padL}
          y1={y(r)}
          x2={padL + w}
          y2={y(r)}
          stroke="var(--ink)"
          strokeWidth={start === 1 && r === 0 ? 3.5 : 1}
        />
      ))}

      {/* Fretnummers links */}
      {Array.from({ length: rows }, (_, r) => (
        <text
          key={r}
          x={padL - 5 * size}
          y={y(r) + cell * 0.68}
          fontSize={9 * size}
          textAnchor="end"
          fill="var(--ink-3)"
          fontWeight="700"
        >
          {start + r}
        </text>
      ))}

      {/* Kruisjes en nulletjes */}
      {voicing.frets.map((f, i) => {
        if (f === null) {
          const cx = x(i);
          const r = 3.4 * size;
          return (
            <g key={i} stroke="var(--rust)" strokeWidth={1.8} strokeLinecap="round">
              <line x1={cx - r} y1={padT - 11 * size - r} x2={cx + r} y2={padT - 11 * size + r} />
              <line x1={cx + r} y1={padT - 11 * size - r} x2={cx - r} y2={padT - 11 * size + r} />
            </g>
          );
        }
        if (f === 0) {
          return (
            <circle
              key={i}
              cx={x(i)}
              cy={padT - 11 * size}
              r={3.6 * size}
              fill="none"
              stroke="var(--gold)"
              strokeWidth={1.8}
            />
          );
        }
        return null;
      })}

      {/* Barré als één balk */}
      {voicing.barre && voicing.barre.fret >= start && voicing.barre.fret < start + rows && (
        <rect
          x={x(voicing.barre.from) - 5.5 * size}
          y={y(voicing.barre.fret - start) + cell * 0.5 - 5.5 * size}
          width={(voicing.barre.to - voicing.barre.from) * cell + 11 * size}
          height={11 * size}
          rx={5.5 * size}
          fill="var(--gold)"
          stroke="var(--ink)"
          strokeWidth={1}
        />
      )}

      {/* Vingers */}
      {voicing.frets.map((f, i) => {
        if (f === null || f === 0) return null;
        const row = f - start;
        if (row < 0 || row >= rows) return null;
        const cx = x(i);
        const cy = y(row) + cell * 0.5;
        const finger = voicing.fingers[i];
        return (
          <g key={i}>
            <circle cx={cx} cy={cy} r={6.2 * size} fill="var(--gold)" stroke="var(--ink)" strokeWidth={1} />
            {finger && (
              <text
                x={cx}
                y={cy + 3.2 * size}
                fontSize={9 * size}
                textAnchor="middle"
                fill="var(--ink)"
                fontWeight="800"
              >
                {finger}
              </text>
            )}
          </g>
        );
      })}

      {/* Snaarnamen */}
      {STRING_LABELS.map((s, i) => (
        <text
          key={i}
          x={x(i)}
          y={padT + h + 11 * size}
          fontSize={9 * size}
          textAnchor="middle"
          fill="var(--ink-3)"
          fontWeight="700"
        >
          {s}
        </text>
      ))}
    </svg>
  );
}
