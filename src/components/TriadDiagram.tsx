"use client";

import { TriadShape } from "@/lib/fretboard";

/** Compact halsdiagram: zes snaren, vijf frets, drie stippen. */
export function TriadDiagram({ shape }: { shape: TriadShape | null }) {
  if (!shape) {
    return <div className="h-[74px] w-[64px] rounded border border-dashed border-stone-800" />;
  }

  const start = Math.max(0, shape.lowestFret - (shape.lowestFret > 0 ? 1 : 0));
  const rows = 4;
  const w = 64;
  const h = 74;
  const padX = 8;
  const padY = 12;
  const stringGap = (w - padX * 2) / 5;
  const fretGap = (h - padY * 2) / rows;

  return (
    <svg width={w} height={h} className="shrink-0">
      {/* snaren: index 0 links = laagste E */}
      {Array.from({ length: 6 }, (_, i) => (
        <line
          key={i}
          x1={padX + i * stringGap}
          y1={padY}
          x2={padX + i * stringGap}
          y2={h - padY}
          stroke="#44403c"
          strokeWidth={0.8}
        />
      ))}
      {Array.from({ length: rows + 1 }, (_, i) => (
        <line
          key={i}
          x1={padX}
          y1={padY + i * fretGap}
          x2={w - padX}
          y2={padY + i * fretGap}
          stroke={start === 0 && i === 0 ? "#a8a29e" : "#44403c"}
          strokeWidth={start === 0 && i === 0 ? 2 : 0.8}
        />
      ))}
      {start > 0 && (
        <text x={2} y={padY + fretGap * 0.7} fontSize={7} fill="#78716c">
          {start + 1}
        </text>
      )}
      {shape.frets.map((fret, i) => {
        const stringIndex = 6 - shape.strings[i]; // terug naar 0 = lage E
        const cx = padX + stringIndex * stringGap;
        const rel = fret - start;
        if (fret === 0) {
          return <circle key={i} cx={cx} cy={padY - 5} r={2.5} fill="none" stroke="#d6d3d1" strokeWidth={1} />;
        }
        const cy = padY + (rel - 0.5) * fretGap;
        return <circle key={i} cx={cx} cy={cy} r={4} fill="#d6d3d1" />;
      })}
    </svg>
  );
}
