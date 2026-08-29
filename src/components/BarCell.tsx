"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { HoverCard } from "./HoverCard";
import { VoicingCard } from "./VoicingCard";
import { TriadDiagram } from "./TriadDiagram";
import { keyPalette } from "@/lib/constraints";
import { parseChord, analyzeChord, Key } from "@/lib/theory";
import { triadShape, Inversion, StringSet, STRING_SETS_ORDER } from "@/lib/fretboard";

export type BarValue = { chord: string; triad?: { inversion: Inversion; stringSet: StringSet } | null };

export function BarCell({
  bar,
  songKey,
  playing,
  index,
  flatIndex,
  loop,
  startsPart,
  width,
  sectionIndex,
  onFocus,
  onMoveBar,
  onChange,
  onRemove,
}: {
  bar: BarValue;
  songKey: Key;
  playing: boolean;
  index: number;
  /** De plek van deze maat in het hele stuk; daar rekent de lus mee. */
  flatIndex: number;
  loop: { from: number; to: number } | null;
  /** Eerste maat van een nieuw deel: die krijgt een zwaardere maatstreep. */
  startsPart: boolean;
  width: number;
  sectionIndex: number;
  onFocus: () => void;
  onMoveBar: (from: { s: number; b: number }, to: { s: number; b: number }) => void;
  onChange: (fn: (b: BarValue) => void) => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  const [over, setOver] = useState(false);
  const [peek, setPeek] = useState(false);
  // Erover gaan opent de kiezer; slepen en typen blijven ook gewoon werken.
  const [picking, setPicking] = useState<DOMRect | null>(null);
  // Kleine vertraging bij het sluiten, anders valt de kiezer weg zodra je met
  // de muis het gaatje tussen maat en kaartje oversteekt.
  const closeTimer = useRef<number | null>(null);

  function openPicker(rect: DOMRect) {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    setPicking(rect);
  }
  function closeSoon() {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setPicking(null), 160);
  }
  useEffect(() => () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
  }, []);
  const chord = parseChord(bar.chord);
  const inLoop = !!loop && flatIndex >= loop.from && flatIndex <= loop.to;
  const palette = keyPalette(songKey);
  const degree = chord ? analyzeChord(chord, songKey) : null;
  const shape =
    chord && bar.triad ? triadShape(chord, bar.triad.inversion, bar.triad.stringSet, songKey) : null;

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setOver(false);
    const symbol = e.dataTransfer.getData("text/chord");
    if (symbol) {
      onChange((b) => void (b.chord = symbol));
      return;
    }
    const moved = e.dataTransfer.getData("text/bar");
    if (moved) onMoveBar(JSON.parse(moved), { s: sectionIndex, b: index });
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={handleDrop}
      onMouseEnter={(e) => openPicker(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={closeSoon}
      onClick={(e) => {
        onFocus();
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "BUTTON" || tag === "SELECT" || tag === "OPTION") return;
        openPicker(e.currentTarget.getBoundingClientRect());
      }}
      style={{ width, borderLeftWidth: startsPart ? 4 : undefined }}
      className={`group barline relative h-full shrink-0 cursor-pointer px-2 py-2 transition-colors ${
        over
          ? "bg-[color-mix(in_srgb,var(--sage)_45%,transparent)]"
          : playing
            ? "bg-[color-mix(in_srgb,var(--gold)_38%,transparent)]"
            : inLoop
              ? "bg-[color-mix(in_srgb,var(--sage)_16%,transparent)]"
              : ""
      }`}
    >
      {/* De lus als een streep boven de maten die meedoen, met een haakje aan
          het begin en aan het eind. */}
      {inLoop && (
        <span
          aria-hidden
          className={`absolute -top-px left-0 right-0 h-[3px] bg-[var(--sage-deep)] ${
            loop!.from === flatIndex ? "rounded-l-full" : ""
          } ${loop!.to === flatIndex ? "rounded-r-full" : ""}`}
          style={{
            left: loop!.from === flatIndex ? "3px" : 0,
            right: loop!.to === flatIndex ? "3px" : 0,
          }}
        />
      )}
      {/* Het maatnummer, en op dezelfde plek de greep om te slepen zodra je
          erover gaat. Op een baan die opzij schuift wil je weten waar je bent. */}
      <span className="absolute left-1.5 top-0.5 text-[10px] font-bold leading-none tabular-nums text-[var(--ink-3)] opacity-60 transition group-hover:opacity-0">
        {flatIndex + 1}
      </span>
      <span
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/bar", JSON.stringify({ s: sectionIndex, b: index }));
          e.dataTransfer.effectAllowed = "move";
        }}
        title={t.dragToReorder}
        className="absolute left-1 top-0.5 cursor-grab text-[11px] leading-none text-[var(--ink-3)] opacity-0 transition group-hover:opacity-100 active:cursor-grabbing"
      >
        ⠿
      </span>
      <button
        onClick={onRemove}
        title={t.removeBar}
        className="absolute right-1 top-0.5 text-[12px] leading-none text-[var(--ink-3)] opacity-0 transition hover:text-[var(--rust)] group-hover:opacity-100"
      >
        ×
      </button>

      <input
        value={bar.chord}
        onChange={(e) => onChange((b) => void (b.chord = e.target.value))}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onFocus={(e) => openPicker(e.currentTarget.parentElement!.getBoundingClientRect())}
        placeholder="·"
        className="display w-full bg-transparent text-center text-[18px] outline-none placeholder:text-[var(--ink-3)]"
      />

      <div
        className="relative mt-0.5 text-center"
        onMouseEnter={() => setPeek(true)}
        onMouseLeave={() => setPeek(false)}
      >
        {degree ? (
          <span
            className={`cursor-help text-[12px] ${
              degree.diatonic ? "text-[var(--ink-2)]" : "text-[var(--rust)]"
            }`}
          >
            {degree.numeral}
          </span>
        ) : (
          <span className="text-[12px] text-transparent">·</span>
        )}
        {peek && chord && (
          <div className="absolute left-1/2 top-full z-30 -translate-x-1/2 pt-1">
            <VoicingCard
              symbol={bar.chord}
              songKey={songKey}
              stringSet={bar.triad?.stringSet ?? "1-3"}
            />
          </div>
        )}
      </div>

      <HoverCard anchor={picking} place="below" width={236} interactive>
        {/* Een portal bubbelt door de React-boom, dus zonder dit opent de klik
            op een akkoord de kiezer meteen weer via de maat eronder. */}
        <div
          className="panel-soft p-2.5"
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => picking && openPicker(picking)}
          onMouseLeave={closeSoon}
        >
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="label">{t.pickChord}</span>
            <button
              onClick={() => {
                onChange((b) => void (b.chord = ""));
                setPicking(null);
              }}
              className="text-[11px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]"
            >
              {t.clearBar}
            </button>
          </div>
          <ol className="grid grid-cols-4 gap-1.5">
            {palette.map((p, i) => (
              <li key={p.numeral}>
                <button
                  onClick={() => {
                    onChange((b) => void (b.chord = p.symbol));
                    closeSoon();
                  }}
                  className={`slot ${
                    bar.chord === p.symbol ? "slot-active" : ""
                  } flex w-full flex-col items-center py-1`}
                >
                  <span className="text-[9px] font-bold leading-none text-[var(--ink-3)]">
                    {i + 1}
                  </span>
                  <span className="display text-[13px] leading-none">{p.symbol}</span>
                  <span className="text-[9px] font-bold leading-none text-[var(--ink-2)]">
                    {p.numeral}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </HoverCard>

      {chord && (
        <div className="mt-1.5">
          {bar.triad ? (
            <div className="flex items-start justify-center gap-1.5">
              <TriadDiagram shape={shape} />
              <div className="flex min-w-0 flex-col gap-1 pt-1">
                <select
                  value={bar.triad.inversion}
                  onChange={(e) =>
                    onChange((b) => void (b.triad!.inversion = Number(e.target.value) as Inversion))
                  }
                  className="text-[10.5px]"
                >
                  {([0, 1, 2] as Inversion[]).map((i) => (
                    <option key={i} value={i}>{[t.rootPosition, t.firstInversion, t.secondInversion][i]}</option>
                  ))}
                </select>
                <select
                  value={bar.triad.stringSet}
                  onChange={(e) =>
                    onChange((b) => void (b.triad!.stringSet = e.target.value as StringSet))
                  }
                  className="text-[10.5px]"
                >
                  {STRING_SETS_ORDER.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <button
                  onClick={() => onChange((b) => void (b.triad = null))}
                  className="text-left text-[10.5px] text-[var(--ink-3)] hover:text-[var(--rust)]"
                >
                  {t.remove}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => onChange((b) => void (b.triad = { inversion: 0, stringSet: "1-3" }))}
              className="w-full text-[11px] font-bold text-[var(--ink-3)] opacity-0 transition hover:text-[var(--ink)] group-hover:opacity-100"
            >
              {t.secondVoice}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
