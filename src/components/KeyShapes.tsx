"use client";

import { keyPalette } from "@/lib/constraints";
import { Key, keyLabel, parseChord } from "@/lib/theory";
import { voicingsFor } from "@/lib/chords";
import { ChordDiagram } from "./ChordDiagram";
import { useT } from "@/i18n/client";

/**
 * Alle grepen van een toonsoort op één rij. Dit is het naslagwerk bij de quest:
 * je ziet meteen dat zeven akkoorden samen de hele toonsoort vormen.
 */
export function KeyShapes({ songKey }: { songKey: Key }) {
  const { t } = useT();
  const palette = keyPalette(songKey);

  return (
    <section className="panel-soft p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="label">{t.moreOnKey(keyLabel(songKey, t))}</h2>
        <span className="text-[12px] text-[var(--ink-3)]">{t.shapes}</span>
      </div>

      <ol className="flex flex-wrap gap-x-5 gap-y-4">
        {palette.map((p, i) => {
          const chord = parseChord(p.symbol);
          const v = chord ? voicingsFor(chord, songKey)[0] : null;
          return (
            <li key={p.numeral} className="flex flex-col items-center">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[10px] font-bold text-[var(--ink-3)]">{i + 1}</span>
                <span className="display text-[15px] leading-none">{p.symbol}</span>
                <span className="text-[11px] font-bold text-[var(--ink-2)]">{p.numeral}</span>
              </div>
              {v ? (
                <ChordDiagram voicing={v} size={0.92} />
              ) : (
                <span className="my-6 text-[11px] text-[var(--ink-3)]">{t.notPlayable}</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
