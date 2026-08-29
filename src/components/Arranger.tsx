"use client";

import { RefObject, useEffect, useRef } from "react";
import { useT } from "@/i18n/client";
import { Take } from "@/db/schema";
import { SongData, TrackSpec, sectionKey, sectionOffset, totalBars, tracksOf } from "@/lib/song";
import { takeRange } from "@/lib/comp";
import { BarCell } from "./BarCell";

/** Eén maat is overal even breed; daar hangt de hele uitlijning aan. */
export const BAR_W = 140;

const RULER_H = 22;
const PARTS_H = 30;
const CHORDS_H = 104;
const TAKE_H = 30;
/** Een spoorkop heeft dit minstens nodig: naam, kanaal, meter, golfvorm. */
const TRACK_MIN_H = 118;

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
  renderTrackHeader,
  onAddTrack,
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
  renderTrackHeader: (track: TrackSpec, height: number) => React.ReactNode;
  onAddTrack: () => void;
  playheadRef: RefObject<HTMLDivElement | null>;
  /** Per spoor het blok dat meegroeit terwijl je opneemt. */
  recordRegionRef: RefObject<Map<string, HTMLDivElement | null>>;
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

  // Een muiswiel geeft verticaal, en hier wil je zijwaarts. Zonder dit moet je
  // shift indrukken om door je stuk te lopen, en dat is geen manier van werken.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (el!.scrollWidth <= el!.clientWidth) return;
      e.preventDefault();
      el!.scrollLeft += e.deltaY;
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scrollerRef]);

  // Per spoor zijn opnames, en hoe hoog dat spoor daardoor moet zijn. Twee
  // rondes over dezelfde maten liggen onder elkaar; dat is precies het stapeltje
  // waaruit je kiest.
  const tracks = tracksOf(song);
  const perTrack = tracks.map((track) => {
    const mine = takes.filter(
      (take) => (take.trackId || tracks[0].id) === track.id && takeRange(take).from < total,
    );
    const height = Math.max(TRACK_MIN_H, (mine.length + 1) * TAKE_H + 8);
    return { track, takes: mine, height };
  });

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
          {perTrack.map(({ track, height }) => (
            <div
              key={track.id}
              className="overflow-hidden border-t border-dotted border-[var(--ink-3)] pt-1.5"
              style={{ height }}
            >
              {renderTrackHeader(track, height)}
            </div>
          ))}
          <button
            onClick={onAddTrack}
            className="slot mt-1.5 w-full px-2 py-1 text-[11px] font-bold text-[var(--ink-2)]"
          >
            + {t.addTrack}
          </button>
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

            {/* Je opnames, per spoor, elk op de maat waar ze begonnen. Klik een
                maat aan om te kiezen welke opname je daar houdt. */}
            {perTrack.map(({ track, takes: mine, height }) => (
              <div
                key={track.id}
                className="relative border-t border-dotted border-[var(--ink-3)]"
                style={{ height }}
              >
                {mine.map((take, row) => {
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

                {/* Wat er nu op dit spoor opgenomen wordt, groeiend met de playhead. */}
                <div
                  ref={(el) => void recordRegionRef.current?.set(track.id, el)}
                  className="pointer-events-none absolute rounded-[5px] border border-[var(--rust)] bg-[color-mix(in_srgb,var(--rust)_22%,transparent)]"
                  style={{
                    top: mine.length * TAKE_H + 4,
                    height: TAKE_H - 4,
                    left: 0,
                    width: 0,
                    display: recording && track.armed ? "block" : "none",
                  }}
                />
              </div>
            ))}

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
