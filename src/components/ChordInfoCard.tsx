"use client";

import { Key, parseChord, baseNumeral } from "@/lib/theory";
import { voicingsFor, voicingNotes } from "@/lib/chords";
import { triadShape } from "@/lib/fretboard";
import { ChordDiagram } from "./ChordDiagram";
import { TriadDiagram } from "./TriadDiagram";
import { useT } from "@/i18n/client";

function role(numeral: string): "rest" | "moving" | "tension" {
  const n = baseNumeral(numeral).replace("°", "").toUpperCase();
  if (n === "I" || n === "VI" || n === "III") return "rest";
  if (n === "IV" || n === "II") return "moving";
  return "tension";
}

const ROLE_COLOR = { rest: "var(--sage-deep)", moving: "var(--sky)", tension: "var(--rust)" } as const;

/** Alles wat je over een akkoord wil weten zonder erop te klikken. */
export function ChordInfoCard({
  symbol,
  numeral,
  songKey,
}: {
  symbol: string;
  numeral: string;
  songKey: Key;
}) {
  const { t } = useT();
  const chord = parseChord(symbol);
  if (!chord) return null;

  const kind = role(numeral);
  const voicings = voicingsFor(chord, songKey);
  const first = voicings[0];
  const notes = first ? voicingNotes(first, songKey) : [];
  const unique = [...new Set(notes)];

  return (
    <div className="panel-soft w-full p-3">
      <div className="flex items-baseline gap-2">
        <span className="display text-[18px] leading-none">{symbol}</span>
        <span className="text-[12px] font-bold text-[var(--ink-2)]">{numeral}</span>
        <span
          className="ml-auto rounded-full px-2 py-0.5 text-[10px] font-extrabold text-[var(--parch-lit)]"
          style={{ background: ROLE_COLOR[kind] }}
        >
          {kind === "rest" ? t.roleRest : kind === "moving" ? t.roleMoving : t.roleTension}
        </span>
      </div>

      <p className="mt-1 text-[11.5px] text-[var(--ink-2)]">
        {t.inThisChord}: <span className="font-bold text-[var(--ink)]">{unique.join(" · ")}</span>
      </p>

      <hr className="dotted my-2" />

      <div className="flex flex-wrap items-start gap-3">
        {first && (
          <div className="flex flex-col items-center">
            <ChordDiagram voicing={first} size={0.86} />
            <span className="text-[10px] font-bold text-[var(--ink-3)]">
              {t.shapeNames[first.shape] ?? first.shape}
            </span>
            {first.partial && (
              <span className="max-w-[110px] text-center text-[9.5px] leading-tight text-[var(--rust)]">
                {t.partialShape}
              </span>
            )}
          </div>
        )}
        <div className="flex gap-2">
          {([0, 1, 2] as const).map((inv) => {
            const shape = triadShape(chord, inv, "1-3", songKey);
            return (
              <div key={inv} className="flex flex-col items-center">
                <TriadDiagram shape={shape} />
                <span className="text-[9px] leading-tight text-[var(--ink-3)]">
                  {[t.rootPosition, t.firstInversion, t.secondInversion][inv]}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
