"use client";

import { parseChord, Key } from "@/lib/theory";
import { triadShape, Inversion, StringSet } from "@/lib/fretboard";
import { useT } from "@/i18n/client";
import { TriadDiagram } from "./TriadDiagram";

const INVERSIONS: Inversion[] = [0, 1, 2];

/** De drie omkeringen van hetzelfde akkoord op één snarenset. */
export function VoicingCard({
  symbol,
  songKey,
  stringSet = "1-3",
}: {
  symbol: string;
  songKey: Key;
  stringSet?: StringSet;
}) {
  const { t } = useT();
  const labels = [t.rootPosition, t.firstInversion, t.secondInversion];
  const chord = parseChord(symbol);
  if (!chord) return null;

  return (
    <figure className="panel-soft w-max px-3.5 pb-2.5 pt-2 shadow-[0_8px_20px_-10px_rgba(61,48,37,0.6)]">
      <figcaption className="mb-1.5 flex items-baseline gap-2">
        <span className="display text-[15px] leading-none">{symbol}</span>
        <span className="label">{t.triadsOnStrings(stringSet)}</span>
      </figcaption>
      <div className="flex gap-3.5">
        {INVERSIONS.map((inv) => {
          const shape = triadShape(chord, inv, stringSet, songKey);
          return (
            <div key={inv} className="flex flex-col items-center">
              <TriadDiagram shape={shape} />
              <span className="mt-1 text-[10.5px] leading-tight text-[var(--ink-2)]">
                {labels[inv]}
              </span>
              <span className="text-[10.5px] leading-tight text-[var(--ink-3)]">
                {shape ? shape.notes.join(" ") : t.notPlayable}
              </span>
            </div>
          );
        })}
      </div>
    </figure>
  );
}
