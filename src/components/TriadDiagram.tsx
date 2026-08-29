"use client";

import { TriadShape } from "@/lib/fretboard";

/**
 * Halsdiagram zoals het in een lesboek getekend staat: zes snaren, vier vakjes,
 * inkt op papier. De topbalk is dik als de greep bij de kop begint.
 */
export function TriadDiagram({ shape }: { shape: TriadShape | null }) {
  const w = 58;
  const h = 68;
  const padX = 9;
  const padY = 13;
  const rows = 4;
  const stringGap = (w - padX * 2) / 5;
  const fretGap = (h - padY * 2) / rows;

  if (!shape) {
    return <svg width={w} height={h} aria-hidden />;
  }

  const start = Math.max(0, shape.lowestFret - (shape.lowestFret > 0 ? 1 : 0));
  const openFret = start === 0;

  return (
    <svg width={w} height={h} aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <line
          key={i}
          x1={padX + i * stringGap}
          y1={padY}
          x2={padX + i * stringGap}
          y2={h - padY}
          stroke="var(--ink-2)"
          strokeWidth={0.9}
          strokeLinecap="round"
        />
      ))}
      {Array.from({ length: rows + 1 }, (_, i) => (
        <line
          key={i}
          x1={padX - (openFret && i === 0 ? 1 : 0)}
          y1={padY + i * fretGap}
          x2={w - padX + (openFret && i === 0 ? 1 : 0)}
          y2={padY + i * fretGap}
          stroke="var(--ink-2)"
          strokeWidth={openFret && i === 0 ? 3 : 0.9}
          strokeLinecap="round"
        />
      ))}
      {start > 0 && (
        <text
          x={2}
          y={padY + fretGap * 0.72}
          fontSize={8.5}
          fill="var(--ink-3)"
          fontFamily="var(--font-ui)"
        >
          {start + 1}
        </text>
      )}
      {shape.frets.map((fret, i) => {
        const stringIndex = 6 - shape.strings[i];
        const cx = padX + stringIndex * stringGap;
        if (fret === 0) {
          return (
            <circle
              key={i}
              cx={cx}
              cy={padY - 6}
              r={2.6}
              fill="none"
              stroke="var(--ink-2)"
              strokeWidth={1.1}
            />
          );
        }
        const cy = padY + (fret - start - 0.5) * fretGap;
        return <circle key={i} cx={cx} cy={cy} r={4.1} fill="var(--ink)" />;
      })}
    </svg>
  );
}
