"use client";

// Drieklanken op de hals. Bekijken: kies een akkoord en een snarenset, en zie
// waar alle omkeringen liggen, met per noot of het de grondtoon, terts of kwint
// is. Testen: de app vraagt een akkoord in een omkering op een set, jij klikt
// de drie noten aan.
//
// Alles komt uit allTriadShapes en de stemming; hier staat geen enkele noot met
// de hand. De hoge E staat bovenaan (stringRow), zoals in elk gitaardiagram.

import { useMemo, useState } from "react";
import { useT } from "@/i18n/client";
import { PRACTICE } from "@/i18n/practice";
import { parseChord, chordSpelling, Chord } from "@/lib/theory";
import {
  allTriadShapes,
  Inversion,
  NECK_FRETS,
  STANDARD_TUNING,
  STRING_SETS_ORDER,
  StringSet,
  TriadShape,
} from "@/lib/fretboard";
import { stringRow, STRING_NAMES_TOP_DOWN } from "@/lib/caged";
import { playMidi } from "@/lib/audio";

type Q = "maj" | "min" | "dim" | "aug";
const SUFFIX: Record<Q, string> = { maj: "", min: "m", dim: "dim", aug: "aug" };
// Spelling zoals musici hem schrijven: Db majeur, C# mineur.
const ROOTS: Record<Q, string[]> = {
  maj: ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"],
  min: ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"],
  dim: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "Bb", "B"],
  aug: ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"],
};
const ROLE_COLOR: Record<number, string> = { 1: "var(--rust)", 3: "var(--gold)", 5: "var(--sky)" };

/** Midi-noot op een snaar (6 = laagste) en fret. */
const pitchAt = (stringNo: number, fret: number) => STANDARD_TUNING[6 - stringNo] + fret;

/** Welke rol (1, 3 of 5) een toonhoogteklasse in de drieklank speelt. */
function roleOf(chord: Chord, pc: number): number | null {
  const i = chord.intervals.findIndex((iv) => (chord.root + iv) % 12 === pc);
  return i < 0 ? null : [1, 3, 5][i];
}

function nameOf(chord: Chord, pc: number): string {
  const i = chord.intervals.findIndex((iv) => (chord.root + iv) % 12 === pc);
  return i < 0 ? "?" : chordSpelling(chord)[i];
}

interface Dot {
  string: number;
  fret: number;
  role: number;
  faint?: boolean;
  wrong?: boolean;
}

// --- De hals ---------------------------------------------------------------

const W = 50; // breedte van een fretvak
const LEFT = 52; // ruimte voor snaarnamen en de losse snaar
const TOP = 18;
const GAP = 25;

function fretX(fret: number) {
  return fret === 0 ? LEFT - 18 : LEFT + (fret - 0.5) * W;
}
function rowY(stringNo: number) {
  return TOP + stringRow(stringNo) * GAP;
}

function Neck({
  dots,
  shapes,
  clickable,
  onCell,
  labelFor,
}: {
  dots: Dot[];
  shapes?: { frets: number[]; strings: number[]; strong: boolean }[];
  clickable?: number[];
  onCell?: (stringNo: number, fret: number) => void;
  labelFor: (d: Dot) => string;
}) {
  const width = LEFT + NECK_FRETS * W + 12;
  const height = TOP + 5 * GAP + 30;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="block w-full min-w-[720px]" role="img">
      {/* Fretdraden en de topkam */}
      {Array.from({ length: NECK_FRETS + 1 }, (_, f) => (
        <line
          key={f}
          x1={LEFT + f * W}
          x2={LEFT + f * W}
          y1={TOP}
          y2={TOP + 5 * GAP}
          stroke="var(--ink-2)"
          strokeWidth={f === 0 ? 5 : 1.4}
        />
      ))}
      {/* Stippen op de hals */}
      {[3, 5, 7, 9, 15].map((f) => (
        <circle key={f} cx={LEFT + (f - 0.5) * W} cy={TOP + 2.5 * GAP} r={5} fill="var(--parch-deep)" />
      ))}
      {[12].map((f) => (
        <g key={f}>
          <circle cx={LEFT + (f - 0.5) * W} cy={TOP + 1.5 * GAP} r={5} fill="var(--parch-deep)" />
          <circle cx={LEFT + (f - 0.5) * W} cy={TOP + 3.5 * GAP} r={5} fill="var(--parch-deep)" />
        </g>
      ))}
      {/* Snaren, dikker naar beneden */}
      {[1, 2, 3, 4, 5, 6].map((s) => (
        <g key={s}>
          <line x1={LEFT} x2={LEFT + NECK_FRETS * W} y1={rowY(s)} y2={rowY(s)} stroke="var(--ink)" strokeWidth={0.8 + s * 0.28} />
          <text x={8} y={rowY(s) + 4} fontSize="12" fontWeight="800" fill="var(--ink-3)">
            {STRING_NAMES_TOP_DOWN[stringRow(s)]}
          </text>
        </g>
      ))}
      {/* Fretnummers */}
      {Array.from({ length: NECK_FRETS + 1 }, (_, f) => (
        <text key={f} x={fretX(f)} y={TOP + 5 * GAP + 20} fontSize="11" textAnchor="middle" fill="var(--ink-3)">
          {f}
        </text>
      ))}

      {/* De snaren waar de vraag over gaat, als zachte band */}
      {clickable?.map((s) => (
        <rect
          key={`band-${s}`}
          x={LEFT - 34}
          y={rowY(s) - GAP / 2 + 2}
          width={NECK_FRETS * W + 34}
          height={GAP - 4}
          rx={6}
          fill="color-mix(in srgb, var(--sage) 22%, transparent)"
          pointerEvents="none"
        />
      ))}

      {/* Klikvlakken voor de quiz */}
      {clickable?.map((s) =>
        Array.from({ length: NECK_FRETS + 1 }, (_, f) => (
          <rect
            key={`${s}-${f}`}
            x={f === 0 ? LEFT - 34 : LEFT + (f - 1) * W}
            y={rowY(s) - GAP / 2}
            width={f === 0 ? 32 : W}
            height={GAP}
            className="triad-cell"
            onClick={() => onCell?.(s, f)}
          />
        )),
      )}

      {/* Lijnen tussen de drie noten van een greep */}
      {shapes?.map((sh, i) => (
        <polyline
          key={i}
          points={sh.frets.map((f, k) => `${fretX(f)},${rowY(sh.strings[k])}`).join(" ")}
          fill="none"
          stroke="var(--ink)"
          strokeWidth={sh.strong ? 3 : 1.5}
          strokeOpacity={sh.strong ? 0.55 : 0.18}
          strokeLinejoin="round"
        />
      ))}

      {dots.map((d, i) => (
        <g key={i} opacity={d.faint ? 0.3 : 1} pointerEvents="none">
          <circle
            cx={fretX(d.fret)}
            cy={rowY(d.string)}
            r={11}
            fill={d.wrong ? "var(--parch-lit)" : ROLE_COLOR[d.role] ?? "var(--ink-3)"}
            stroke={d.wrong ? "var(--rust)" : "var(--ink)"}
            strokeWidth={d.wrong ? 2.5 : 1.5}
            strokeDasharray={d.wrong ? "3 2" : undefined}
          />
          <text x={fretX(d.fret)} y={rowY(d.string) + 4} fontSize="11" fontWeight="800" textAnchor="middle" fill="var(--ink)">
            {labelFor(d)}
          </text>
        </g>
      ))}
    </svg>
  );
}

// --- Het scherm ------------------------------------------------------------

function shapePitches(t: TriadShape) {
  return t.frets.map((f, i) => pitchAt(t.strings[i], f));
}

function randomQuestion() {
  const quality: Q = Math.random() < 0.5 ? "maj" : "min";
  const roots = ROOTS[quality];
  return {
    symbol: roots[Math.floor(Math.random() * roots.length)] + SUFFIX[quality],
    set: STRING_SETS_ORDER[Math.floor(Math.random() * 4)],
    inversion: Math.floor(Math.random() * 3) as Inversion,
  };
}

export function TriadTrainer() {
  const { lang } = useT();
  const p = PRACTICE[lang];
  const [mode, setMode] = useState<"explore" | "quiz">("explore");

  // Bekijken
  const [quality, setQuality] = useState<Q>("maj");
  const [rootName, setRootName] = useState("C");
  const [set, setSet] = useState<StringSet>("1-3");
  const [inv, setInv] = useState<Inversion | "all">("all");
  const [labels, setLabels] = useState<"role" | "name">("role");

  const symbol = rootName + SUFFIX[quality];
  const chord = parseChord(symbol)!;
  const spelled = chordSpelling(chord);
  const shapes = useMemo(() => allTriadShapes(parseChord(symbol)!, set), [symbol, set]);

  // Testen
  const [question, setQuestion] = useState(() => ({ symbol: "C", set: "1-3" as StringSet, inversion: 0 as Inversion }));
  const [picks, setPicks] = useState<Record<number, number>>({});
  const [verdict, setVerdict] = useState<null | { ok: boolean; answer: TriadShape }>(null);
  const [score, setScore] = useState({ ok: 0, total: 0 });

  const qChord = parseChord(question.symbol)!;
  const qShapes = allTriadShapes(qChord, question.set).filter((t) => t.inversion === question.inversion);
  const qStrings = qShapes[0]?.strings ?? [];

  const label = (d: Dot, c: Chord) => {
    if (labels === "role" || mode === "quiz") return d.role ? String(d.role) : "";
    return nameOf(c, pitchAt(d.string, d.fret) % 12);
  };

  const pick = (stringNo: number, fret: number) => {
    if (verdict) return;
    setPicks((cur) => {
      const next = { ...cur };
      if (next[stringNo] === fret) delete next[stringNo];
      else next[stringNo] = fret;
      return next;
    });
    void playMidi([pitchAt(stringNo, fret)]);
  };

  const check = () => {
    const frets = qStrings.map((s) => picks[s]);
    const hit = qShapes.find((t) => t.frets.every((f, i) => f === frets[i]));
    // Het dichtstbijzijnde goede antwoord tonen als het fout is.
    const avg = frets.reduce((a, b) => a + b, 0) / 3;
    const answer =
      hit ??
      [...qShapes].sort(
        (a, b) => Math.abs(a.lowestFret - avg) - Math.abs(b.lowestFret - avg),
      )[0];
    setVerdict({ ok: !!hit, answer });
    setScore((s) => ({ ok: s.ok + (hit ? 1 : 0), total: s.total + 1 }));
    void playMidi(shapePitches(answer), { strum: 0.06 });
  };

  const nextQuestion = () => {
    let q = randomQuestion();
    while (q.symbol === question.symbol && q.set === question.set && q.inversion === question.inversion) q = randomQuestion();
    setQuestion(q);
    setPicks({});
    setVerdict(null);
  };

  // --- weergave -------------------------------------------------------------
  const exploreDots: Dot[] = shapes.flatMap((t) =>
    t.frets.map((f, i) => ({
      string: t.strings[i],
      fret: f,
      role: roleOf(chord, pitchAt(t.strings[i], f) % 12) ?? 0,
      faint: inv !== "all" && t.inversion !== inv,
    })),
  );

  const quizDots: Dot[] = verdict
    ? [
        ...verdict.answer.frets.map((f, i) => ({
          string: verdict.answer.strings[i],
          fret: f,
          role: roleOf(qChord, pitchAt(verdict.answer.strings[i], f) % 12) ?? 0,
        })),
        ...Object.entries(picks)
          .filter(([s, f]) => !verdict.answer.strings.some((as, i) => as === Number(s) && verdict.answer.frets[i] === f))
          .map(([s, f]) => ({ string: Number(s), fret: f, role: 0, wrong: true })),
      ]
    : Object.entries(picks).map(([s, f]) => ({ string: Number(s), fret: f, role: 0 }));

  const picked = qStrings.map((s) => picks[s]);
  const pickedNames = picked.every((f) => f !== undefined)
    ? picked.map((f, i) => nameOf(qChord, pitchAt(qStrings[i], f) % 12) === "?" ? noteGuess(pitchAt(qStrings[i], f)) : nameOf(qChord, pitchAt(qStrings[i], f) % 12)).join(" ")
    : "";

  return (
    <div className="flex flex-col gap-4">
      <p className="mx-auto max-w-2xl text-center text-[13.5px] text-[var(--ink-2)]">{p.triadIntro}</p>

      <div className="mx-auto flex gap-1.5">
        {(["explore", "quiz"] as const).map((m) => (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              if (m === "quiz" && score.total === 0) nextQuestion();
            }}
            className={`slot ${mode === m ? "slot-active" : ""} px-4 py-1.5 text-[14px] font-extrabold`}
          >
            {m === "explore" ? p.explore : p.quiz}
          </button>
        ))}
      </div>

      {mode === "explore" ? (
        <>
          <div className="grid gap-3 md:grid-cols-[1fr_auto]">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-1">
                {(["maj", "min", "dim", "aug"] as Q[]).map((q) => (
                  <button
                    key={q}
                    onClick={() => {
                      setQuality(q);
                      // Dezelfde grondtoon, gespeld zoals bij deze soort hoort.
                      const idx = ROOTS[quality].indexOf(rootName);
                      setRootName(ROOTS[q][idx >= 0 ? idx : 0]);
                    }}
                    className={`slot ${quality === q ? "slot-active" : ""} px-3 py-1 text-[13px] font-bold`}
                  >
                    {p.quality[q]}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1">
                {ROOTS[quality].map((r) => (
                  <button
                    key={r}
                    onClick={() => setRootName(r)}
                    className={`slot ${rootName === r ? "slot-active" : ""} w-11 py-1 text-[14px] font-bold`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="label mr-1">{p.stringSet}</span>
                {STRING_SETS_ORDER.map((s) => (
                  <button
                    key={s}
                    onClick={() => setSet(s)}
                    className={`slot ${set === s ? "slot-active" : ""} px-2.5 py-1 text-[13px] font-bold`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="label mr-1">{p.inversion}</span>
                {(["all", 0, 1, 2] as const).map((i) => (
                  <button
                    key={i}
                    onClick={() => setInv(i)}
                    className={`slot ${inv === i ? "slot-active" : ""} px-2.5 py-1 text-[13px] font-bold`}
                  >
                    {i === "all" ? p.allInversions : p.inversions[i]}
                  </button>
                ))}
              </div>
            </div>

            <div className="panel-soft min-w-[230px] p-3">
              <div className="display text-[26px] leading-none">{symbol}</div>
              <div className="mt-2 flex gap-2">
                {spelled.map((n, i) => (
                  <span key={i} className="flex flex-col items-center">
                    <span
                      className="grid h-8 w-8 place-items-center rounded-full border-[1.5px] border-[var(--ink)] text-[13px] font-extrabold"
                      style={{ background: ROLE_COLOR[[1, 3, 5][i]] }}
                    >
                      {n}
                    </span>
                    <span className="text-[10.5px] text-[var(--ink-2)]">
                      {[1, 3, 5][i]} · {p.role[[1, 3, 5][i]]}
                    </span>
                  </span>
                ))}
              </div>
              {inv !== "all" && <p className="mt-2 text-[12px] text-[var(--ink-2)]">{p.inversionExplain[inv]}</p>}
              <div className="mt-2 flex gap-1 text-[11.5px]">
                {(["role", "name"] as const).map((l) => (
                  <button
                    key={l}
                    onClick={() => setLabels(l)}
                    className={`slot ${labels === l ? "slot-active" : ""} px-2 py-0.5 font-bold`}
                  >
                    {l === "role" ? "1 3 5" : spelled.join(" ")}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="panel-soft overflow-x-auto p-2">
            <Neck
              dots={exploreDots}
              shapes={shapes.map((t) => ({ frets: t.frets, strings: t.strings, strong: inv === "all" || t.inversion === inv }))}
              labelFor={(d) => label(d, chord)}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {shapes
              .filter((t) => inv === "all" || t.inversion === inv)
              .map((t, i) => (
                <button
                  key={i}
                  onClick={() => void playMidi(shapePitches(t), { strum: 0.06 })}
                  className="slot flex flex-col items-start px-3 py-1.5 text-left"
                >
                  <span className="text-[12.5px] font-extrabold">
                    {p.play} · {p.inversions[t.inversion]}
                  </span>
                  <span className="text-[11.5px] text-[var(--ink-2)]">
                    {p.fret} {t.frets.join("-")} · {t.frets.map((f, k) => nameOf(chord, pitchAt(t.strings[k], f) % 12)).join(" ")}
                  </span>
                </button>
              ))}
          </div>
        </>
      ) : (
        <>
          <div className="panel-soft mx-auto w-full max-w-2xl p-3 text-center">
            <p className="display text-[19px] leading-snug">
              {p.quizAsk(question.symbol, p.inversions[question.inversion], p.setLabel(question.set))}
            </p>
            <p className="mt-0.5 text-[12.5px] text-[var(--ink-2)]">
              {p.quizHow} {p.inversionExplain[question.inversion]}
            </p>
            {verdict && (
              <p className={`mt-1.5 text-[14px] font-bold ${verdict.ok ? "text-[var(--sage-deep)]" : "text-[var(--rust)]"}`}>
                {verdict.ok ? p.correct : `${p.wrong} ${verdict.answer.frets.join("-")}.`}{" "}
                {!verdict.ok && pickedNames && p.wrongWhy(pickedNames)}
              </p>
            )}
            <div className="mt-2 flex items-center justify-center gap-2">
              {!verdict ? (
                <button
                  onClick={check}
                  disabled={picked.some((f) => f === undefined)}
                  className="slot px-4 py-1.5 text-[14px] font-extrabold disabled:opacity-40"
                >
                  {p.check}
                </button>
              ) : (
                <button onClick={nextQuestion} className="slot slot-active px-4 py-1.5 text-[14px] font-extrabold">
                  {p.next}
                </button>
              )}
              <span className="text-[12px] text-[var(--ink-3)]">{p.score(score.ok, score.total)}</span>
            </div>
          </div>

          <div className="panel-soft overflow-x-auto p-2">
            <Neck
              dots={quizDots}
              clickable={verdict ? undefined : qStrings}
              onCell={pick}
              labelFor={(d) => (verdict && d.role ? String(d.role) : "")}
            />
          </div>
        </>
      )}
    </div>
  );
}

/** Naam voor een noot die niet in het akkoord zit; alleen voor "jij koos ...". */
function noteGuess(midi: number): string {
  return ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][midi % 12];
}
