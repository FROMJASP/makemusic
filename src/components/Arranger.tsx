"use client";

import { ReactNode, RefObject, useRef } from "react";
import { useT } from "@/i18n/client";
import { Take } from "@/db/schema";
import { SongData, sectionKey, sectionOffset, totalBars } from "@/lib/song";
import { takeRange } from "@/lib/comp";
import { BarCell } from "./BarCell";

/** Eén maat is overal even breed; daar hangt de hele uitlijning aan. */
export const BAR_W = 140;

const RULER_H = 22;
const PARTS_H = 30;
const CHORDS_H = 104;
const TAKE_H = 30;

/**
 * Het arrangement als één doorlopende tijdbalk. De delen liggen naast elkaar in
 * plaats van onder elkaar, de akkoorden eronder in dezelfde maatverdeling, en
 * daaronder je opnames als blokken op de plek waar ze gespeeld zijn. Links de
 * spoorkoppen, want dat is waar de ingang thuishoort en niet in je arrangement.
 */
export function Arranger({
  song,
  takes,
  loop,
  onSetLoop,
  playingAt,
  selected,
  onSelect,
  update,
  onPlaySection,
  audioHeader,
  playheadRef,
  recordRegionRef,
  scrollerRef,
  recording,
  onDeleteTake,
}: {
  song: SongData;
  takes: Take[];
  loop: { from: number; to: number } | null;
  onSetLoop: (range: { from: number; to: number } | null) => void;
  playingAt: number | null;
  selected: number;
  onSelect: (index: number) => void;
  update: (fn: (draft: SongData) => void) => void;
  onPlaySection: (index: number) => void;
  audioHeader: ReactNode;
  playheadRef: RefObject<HTMLDivElement | null>;
  recordRegionRef: RefObject<HTMLDivElement | null>;
  scrollerRef: RefObject<HTMLDivElement | null>;
  recording: boolean;
  onDeleteTake: (id: string) => void;
}) {
  const { t } = useT();
  const total = totalBars(song);
  const width = Math.max(total, 1) * BAR_W;
  const comp = song.comp ?? {};

  // Slepen over de liniaal zet de lus. Dat is hoe je het in een studio-app doet
  // en het scheelt twee knoppen in elk maatkaartje.
  const dragFrom = useRef<number | null>(null);

  function dragTo(bar: number) {
    const from = dragFrom.current;
    if (from === null) return;
    onSetLoop({ from: Math.min(from, bar), to: Math.max(from, bar) });
  }

  const lanes = takes.filter((take) => takeRange(take).from < total);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex min-w-0">
        {/* De spoorkoppen. */}
        <div className="w-[13.5rem] shrink-0 pr-2">
          <div style={{ height: RULER_H }} />
          <div className="label flex items-center" style={{ height: PARTS_H }}>
            {t.partsTrack}
          </div>
          <div
            className="flex flex-col justify-center border-t border-dotted border-[var(--ink-3)]"
            style={{ height: CHORDS_H }}
          >
            <span className="label">{t.chordsTrack}</span>
            <span className="text-[11px] leading-snug text-[var(--ink-3)]">{t.rulerHint}</span>
          </div>
          <div className="border-t border-dotted border-[var(--ink-3)] pt-2">{audioHeader}</div>
        </div>

        {/* De banen. Alles hangt aan dezelfde maatbreedte, dus alles ligt recht
            onder elkaar: de liniaal, de delen, de akkoorden en je opnames. */}
        <div ref={scrollerRef} className="lane min-w-0 flex-1">
          <div className="relative" style={{ width }}>
            {/* Liniaal met de maatnummers en de lus. */}
            <div
              className="relative flex select-none border-b border-[var(--ink-3)]"
              style={{ height: RULER_H }}
              onPointerUp={() => (dragFrom.current = null)}
              onPointerLeave={() => (dragFrom.current = null)}
            >
              {Array.from({ length: total }, (_, bar) => (
                <button
                  key={bar}
                  onPointerDown={() => {
                    dragFrom.current = bar;
                    onSetLoop({ from: bar, to: bar });
                  }}
                  onPointerEnter={() => dragTo(bar)}
                  title={t.rulerHint}
                  className="shrink-0 border-l border-[var(--ink-3)] text-left text-[10px] font-bold leading-none text-[var(--ink-3)]"
                  style={{ width: BAR_W }}
                >
                  <span className="pl-1.5">{bar + 1}</span>
                </button>
              ))}
              {loop && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-0 top-0 border-x-2 border-[var(--sage-deep)] bg-[color-mix(in_srgb,var(--sage)_35%,transparent)]"
                  style={{ left: loop.from * BAR_W, width: (loop.to - loop.from + 1) * BAR_W }}
                />
              )}
            </div>

            {/* De delen, naast elkaar. */}
            <div className="relative" style={{ height: PARTS_H }}>
              {song.sections.map((section, si) => {
                const left = sectionOffset(song, si) * BAR_W;
                const w = section.bars.length * BAR_W;
                return (
                  <div
                    key={section.id}
                    onClick={() => onSelect(si)}
                    className={`group absolute inset-y-1 flex items-center gap-1 overflow-hidden rounded-[5px] border px-2 ${
                      selected === si
                        ? "border-[var(--sage-deep)] bg-[color-mix(in_srgb,var(--sage)_45%,transparent)]"
                        : "border-[var(--ink-3)] bg-[var(--parch-lit)]"
                    }`}
                    style={{ left, width: Math.max(w - 3, 40) }}
                  >
                    <input
                      value={section.name}
                      onChange={(e) =>
                        update((d) => void (d.sections[si].name = e.target.value))
                      }
                      className="display min-w-0 flex-1 bg-transparent text-[13px] outline-none"
                    />
                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-[var(--ink-3)] opacity-0 transition group-hover:opacity-100">
                      <button onClick={() => onPlaySection(si)} title={t.playPart}>
                        ▶
                      </button>
                      <button
                        onClick={() =>
                          onSetLoop({
                            from: sectionOffset(song, si),
                            to: sectionOffset(song, si) + section.bars.length - 1,
                          })
                        }
                        title={t.loopThisPart}
                      >
                        ⟲
                      </button>
                      <button
                        onClick={() => update((d) => void d.sections[si].bars.push(...emptyBars(4)))}
                        title={t.addBars}
                      >
                        +4
                      </button>
                      {song.sections.length > 1 && (
                        <button
                          onClick={() => update((d) => void d.sections.splice(si, 1))}
                          title={t.removePart}
                          className="hover:text-[var(--rust)]"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* De akkoorden, één doorlopende rij. */}
            <div className="system flex" style={{ height: CHORDS_H }}>
              {song.sections.map((section, si) => {
                const offset = sectionOffset(song, si);
                const key = sectionKey(song, section);
                return section.bars.map((bar, bi) => (
                  <BarCell
                    key={`${section.id}-${bi}`}
                    bar={bar}
                    songKey={key}
                    playing={playingAt === offset + bi}
                    index={bi}
                    flatIndex={offset + bi}
                    loop={loop}
                    startsPart={bi === 0 && si > 0}
                    width={BAR_W}
                    sectionIndex={si}
                    onFocus={() => onSelect(si)}
                    onMoveBar={(from, to) =>
                      update((d) => {
                        const [moved] = d.sections[from.s].bars.splice(from.b, 1);
                        d.sections[to.s].bars.splice(to.b, 0, moved);
                      })
                    }
                    onChange={(fn) => update((d) => fn(d.sections[si].bars[bi]))}
                    onRemove={() => update((d) => void d.sections[si].bars.splice(bi, 1))}
                  />
                ));
              })}
            </div>

            {/* Je opnames, elk op de maat waar ze begonnen. Klik een maat aan om
                te kiezen welke opname je daar houdt. */}
            <div className="relative" style={{ height: Math.max(lanes.length, 1) * TAKE_H + 8 }}>
              {lanes.map((take, row) => {
                const range = takeRange(take);
                const bars = range.to - range.from + 1;
                return (
                  <div
                    key={take.id}
                    className="group absolute flex overflow-hidden rounded-[5px] border border-[var(--ink-3)] bg-[var(--parch-lit)]"
                    style={{
                      left: range.from * BAR_W,
                      width: Math.max(bars * BAR_W - 3, 40),
                      top: row * TAKE_H + 4,
                      height: TAKE_H - 4,
                    }}
                  >
                    {Array.from({ length: bars }, (_, i) => {
                      const bar = range.from + i;
                      const chosen = comp[String(bar)] === take.id;
                      return (
                        <button
                          key={bar}
                          onClick={() =>
                            update((d) => {
                              const next = { ...(d.comp ?? {}) };
                              if (chosen) delete next[String(bar)];
                              else next[String(bar)] = take.id;
                              d.comp = next;
                            })
                          }
                          className={`shrink-0 border-r border-[var(--ink-3)] text-left text-[10px] font-bold ${
                            chosen
                              ? "bg-[var(--sage-deep)] text-[var(--parch-lit)]"
                              : "text-[var(--ink-3)] hover:bg-[var(--sage)]"
                          }`}
                          style={{ width: BAR_W }}
                        >
                          {i === 0 && <span className="pl-1.5">{take.name}</span>}
                        </button>
                      );
                    })}
                    <button
                      onClick={() => onDeleteTake(take.id)}
                      title={t.deleteTake}
                      className="absolute right-1 top-0 text-[12px] leading-tight text-[var(--ink-3)] opacity-0 transition hover:text-[var(--rust)] group-hover:opacity-100"
                    >
                      ×
                    </button>
                  </div>
                );
              })}

              {/* Wat er nu opgenomen wordt, groeiend met de playhead. */}
              <div
                ref={recordRegionRef}
                className="pointer-events-none absolute rounded-[5px] border border-[var(--rust)] bg-[color-mix(in_srgb,var(--rust)_22%,transparent)]"
                style={{
                  top: lanes.length * TAKE_H + 4,
                  height: TAKE_H - 4,
                  left: 0,
                  width: 0,
                  display: recording ? "block" : "none",
                }}
              />
            </div>

            {/* De playhead. Die verzetten we rechtstreeks, niet via de staat:
                zestig keer per seconde hertekenen kan de werkplek niet hebben. */}
            <div
              ref={playheadRef}
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-[var(--rust)]"
              style={{ display: "none" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function emptyBars(n: number) {
  return Array.from({ length: n }, () => ({ chord: "", triad: null }));
}
