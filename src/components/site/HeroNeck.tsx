// De hals op de landingspagina. Geen plaatje maar uitgerekend met dezelfde,
// gecontroleerde code als de app: wat hier staat klopt dus ook.

import { parseChord, chordSpelling, analyzeChord } from "@/lib/theory";
import { allTriadShapes, STANDARD_TUNING } from "@/lib/fretboard";
import { stringRow, STRING_NAMES_TOP_DOWN } from "@/lib/caged";

const FRETS = 12;
const W = 46;
const LEFT = 40;
const TOP = 16;
const GAP = 22;
const ROLE_COLOR: Record<number, string> = { 1: "var(--rust)", 3: "var(--gold)", 5: "var(--sky)" };

const x = (f: number) => (f === 0 ? LEFT - 16 : LEFT + (f - 0.5) * W);
const y = (s: number) => TOP + stringRow(s) * GAP;

export function HeroNeck() {
  const chord = parseChord("C")!;
  const shapes = allTriadShapes(chord, "1-3").filter((t) => Math.max(...t.frets) <= FRETS);
  const role = (pc: number) => [1, 3, 5][chord.intervals.findIndex((iv) => (chord.root + iv) % 12 === pc)];
  const width = LEFT + FRETS * W + 8;
  const height = TOP + 5 * GAP + 26;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="block w-full" role="img" aria-label="C majeur">
      {Array.from({ length: FRETS + 1 }, (_, f) => (
        <line key={f} x1={LEFT + f * W} x2={LEFT + f * W} y1={TOP} y2={TOP + 5 * GAP} stroke="var(--ink-2)" strokeWidth={f === 0 ? 5 : 1.3} />
      ))}
      {[3, 5, 7, 9].map((f) => (
        <circle key={f} cx={LEFT + (f - 0.5) * W} cy={TOP + 2.5 * GAP} r={4.5} fill="var(--parch-deep)" />
      ))}
      <circle cx={LEFT + 11.5 * W} cy={TOP + 1.5 * GAP} r={4.5} fill="var(--parch-deep)" />
      <circle cx={LEFT + 11.5 * W} cy={TOP + 3.5 * GAP} r={4.5} fill="var(--parch-deep)" />
      {[1, 2, 3, 4, 5, 6].map((s) => (
        <g key={s}>
          <line x1={LEFT} x2={LEFT + FRETS * W} y1={y(s)} y2={y(s)} stroke="var(--ink)" strokeWidth={0.7 + s * 0.25} />
          <text x={4} y={y(s) + 4} fontSize="11" fontWeight="800" fill="var(--ink-3)">
            {STRING_NAMES_TOP_DOWN[stringRow(s)]}
          </text>
        </g>
      ))}
      {Array.from({ length: FRETS + 1 }, (_, f) => (
        <text key={f} x={x(f)} y={TOP + 5 * GAP + 18} fontSize="10" textAnchor="middle" fill="var(--ink-3)">
          {f}
        </text>
      ))}
      {shapes.map((t, i) => (
        <g key={i}>
          <polyline
            points={t.frets.map((f, k) => `${x(f)},${y(t.strings[k])}`).join(" ")}
            fill="none"
            stroke="var(--ink)"
            strokeOpacity={0.4}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          {t.frets.map((f, k) => {
            const r = role((STANDARD_TUNING[6 - t.strings[k]] + f) % 12);
            return (
              <g key={k}>
                <circle cx={x(f)} cy={y(t.strings[k])} r={10} fill={ROLE_COLOR[r]} stroke="var(--ink)" strokeWidth={1.5} />
                <text x={x(f)} y={y(t.strings[k]) + 4} fontSize="10.5" fontWeight="800" textAnchor="middle" fill="var(--ink)">
                  {r}
                </text>
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

/** Akkoorden met hun trap en noten, uitgerekend in plaats van ingetypt. */
export function Progression({ symbols, keyTonic }: { symbols: string[]; keyTonic: string }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {symbols.map((s) => {
        const c = parseChord(s)!;
        const deg = analyzeChord(c, { tonic: keyTonic, mode: "major" });
        return (
          <div key={s} className="slot flex flex-col items-center px-2 py-2">
            <span className="text-[11px] font-extrabold tracking-wider text-[var(--ink-3)]">{deg.numeral}</span>
            <span className="display text-[22px] leading-tight">{s}</span>
            <span className="text-[11px] text-[var(--ink-2)]">{chordSpelling(c).join(" ")}</span>
          </div>
        );
      })}
    </div>
  );
}
