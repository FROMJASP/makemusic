"use client";

import { parseChord, Key, noteName } from "@/lib/theory";
import { triadShape, Inversion, StringSet, INVERSION_LABELS } from "@/lib/fretboard";
import { TriadDiagram } from "./TriadDiagram";

const INVERSIONS: Inversion[] = [0, 1, 2];

/** De drie omkeringen van een akkoord op één snarenset, om even te kunnen kijken. */
export function VoicingCard({
  symbol,
  songKey,
  stringSet = "1-3",
}: {
  symbol: string;
  songKey: Key;
  stringSet?: StringSet;
}) {
  const chord = parseChord(symbol);
  if (!chord) return null;

  return (
    <div className="w-max rounded-lg border border-stone-700 bg-stone-900 p-3 shadow-xl shadow-black/60">
      <div className="mb-2 flex items-baseline gap-2">
        <span className="text-sm font-medium text-stone-100">{symbol}</span>
        <span className="text-[10px] text-stone-500">snaren {stringSet}</span>
      </div>
      <div className="flex gap-3">
        {INVERSIONS.map((inv) => {
          const shape = triadShape(chord, inv, stringSet, songKey);
          return (
            <div key={inv} className="flex flex-col items-center gap-1">
              <TriadDiagram shape={shape} />
              <span className="text-[9px] leading-none text-stone-500">
                {INVERSION_LABELS[inv]}
              </span>
              <span className="text-[9px] leading-none text-stone-600">
                {shape ? shape.notes.join(" ") : " "}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[10px] text-stone-600">
        bas: {INVERSIONS.map((i) => {
          const s = triadShape(chord, i, stringSet, songKey);
          return s ? s.bassNote : "?";
        }).join(" / ")}
      </p>
    </div>
  );
}

export function noteLabel(pc: number, key: Key) {
  return noteName(pc, key);
}
