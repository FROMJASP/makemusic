"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Song } from "@/db/schema";
import { Challenge } from "@/content/challenges";
import { SongData, Section, bars as makeBars, sectionKey, emptySong } from "@/lib/song";
import { checkAll } from "@/lib/constraints";
import {
  parseChord,
  analyzeChord,
  keyLabel,
  KEY_CHOICES,
  Key,
  Mode,
  transposeChord,
} from "@/lib/theory";
import {
  triadShape,
  Inversion,
  StringSet,
  STRING_SETS_ORDER,
  INVERSION_LABELS,
} from "@/lib/fretboard";
import { TriadDiagram } from "./TriadDiagram";
import { ChordPalette } from "./ChordPalette";
import { VoicingCard } from "./VoicingCard";
import { upsertSong, deleteSong } from "@/app/actions";

/** Een lege schets slaan we niet op, anders vervuilt elk bezoek de lijst. */
function isBlank(title: string, data: SongData): boolean {
  const hasChord = data.sections.some((s) => s.bars.some((b) => b.chord.trim()));
  return !hasChord && !data.reflection?.trim() && !title.trim();
}

export function SongEditor({ song, challenge }: { song: Song | null; challenge: Challenge }) {
  const router = useRouter();
  const [songId, setSongId] = useState<string | null>(song?.id ?? null);
  const [title, setTitle] = useState(song?.title ?? "");
  const [data, setData] = useState<SongData>(song?.data ?? emptySong(challenge.defaultKey));
  const [saved, setSaved] = useState(true);
  const [, startTransition] = useTransition();
  const first = useRef(true);

  // Autosave: dit is een schetsboek, niet een formulier. Niemand wil hier op opslaan drukken.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!songId && isBlank(title, data)) return;

    setSaved(false);
    const t = setTimeout(() => {
      startTransition(async () => {
        const id = await upsertSong(songId, challenge.id, title.trim() || "Naamloos", data);
        if (!songId) {
          setSongId(id);
          router.refresh();
        }
        setSaved(true);
      });
    }, 700);
    return () => clearTimeout(t);
  }, [title, data, songId, challenge.id, router]);

  function startFresh() {
    setSongId(null);
    setTitle("");
    setData(emptySong(challenge.defaultKey));
    setSaved(true);
    first.current = true;
  }

  const results = useMemo(() => checkAll(challenge.constraints, data), [challenge, data]);
  const doneCount = results.filter((r) => r.satisfied).length;

  function update(fn: (draft: SongData) => void) {
    setData((prev) => {
      const next = structuredClone(prev) as SongData;
      fn(next);
      return next;
    });
  }

  function moveBar(from: { s: number; b: number }, to: { s: number; b: number }) {
    if (from.s === to.s && from.b === to.b) return;
    update((d) => {
      const [moved] = d.sections[from.s].bars.splice(from.b, 1);
      d.sections[to.s].bars.splice(to.b, 0, moved);
    });
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_280px]">
      <div className="space-y-8">
        <div className="space-y-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full border-none bg-transparent text-2xl font-semibold tracking-tight text-stone-100 outline-none placeholder:text-stone-700"
            placeholder="Naamloos"
          />
          <KeyPicker
            value={data.key}
            onChange={(key) =>
              update((d) => {
                const from = d.key;
                d.key = key;
                // Transponeer mee: je wil je idee behouden als je van toonsoort wisselt.
                for (const s of d.sections) {
                  if (s.key) continue;
                  for (const b of s.bars) if (b.chord) b.chord = transposeChord(b.chord, from, key);
                }
              })
            }
          />
        </div>

        <ChordPalette songKey={data.key} />

        {data.sections.map((section, si) => (
          <SectionEditor
            key={section.id}
            section={section}
            song={data}
            sectionIndex={si}
            onMoveBar={moveBar}
            onChange={(fn) => update((d) => fn(d.sections[si]))}
            onRemove={
              data.sections.length > 1
                ? () => update((d) => void d.sections.splice(si, 1))
                : undefined
            }
          />
        ))}

        <button
          onClick={() =>
            update((d) =>
              void d.sections.push({
                id: crypto.randomUUID(),
                name: "Nieuw deel",
                bars: makeBars(4),
              }),
            )
          }
          className="rounded-md border border-dashed border-stone-800 px-4 py-2 text-xs text-stone-500 transition hover:border-stone-700 hover:text-stone-300"
        >
          + sectie
        </button>

        <div className="space-y-2">
          <label className="text-xs font-medium uppercase tracking-wide text-stone-500">
            Wat viel je op?
          </label>
          <textarea
            value={data.reflection ?? ""}
            onChange={(e) => update((d) => void (d.reflection = e.target.value))}
            rows={3}
            placeholder="Eén zin is genoeg. Dit is wat je over een maand terugleest."
            className="w-full rounded-md border border-stone-800 bg-stone-900/40 p-3 text-sm text-stone-200 outline-none placeholder:text-stone-600 focus:border-stone-700"
          />
        </div>

        <div className="flex items-center gap-4">
          {songId && (
            <>
              <button
                onClick={startFresh}
                className="text-xs text-stone-500 transition hover:text-stone-300"
              >
                Nieuwe song beginnen
              </button>
              <form action={deleteSong.bind(null, songId, challenge.id)}>
                <button className="text-xs text-stone-600 transition hover:text-red-400">
                  Verwijderen
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-lg border border-stone-800 bg-stone-900/40 p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xs font-medium uppercase tracking-wide text-stone-500">
              Opdracht
            </h2>
            <span
              className={`text-xs tabular-nums ${
                doneCount === results.length ? "text-emerald-500" : "text-stone-500"
              }`}
            >
              {doneCount}/{results.length}
            </span>
          </div>
          <ul className="mt-3 space-y-2.5">
            {results.map((r, i) => (
              <li key={i} className="flex gap-2 text-xs leading-relaxed">
                <span className={r.satisfied ? "text-emerald-500" : "text-stone-700"}>
                  {r.satisfied ? "✓" : "○"}
                </span>
                <span>
                  <span className={r.satisfied ? "text-stone-400" : "text-stone-300"}>
                    {r.label}
                  </span>
                  {!r.satisfied && r.detail && (
                    <span className="mt-0.5 block text-stone-600">{r.detail}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-xs text-stone-600">
          {!songId ? "Nog niet opgeslagen, begint zodra je iets neerzet" : saved ? "Opgeslagen" : "Opslaan…"}
        </p>
      </aside>
    </div>
  );
}

function KeyPicker({ value, onChange }: { value: Key; onChange: (k: Key) => void }) {
  return (
    <div className="flex items-center gap-2">
      <select
        value={value.tonic}
        onChange={(e) => onChange({ ...value, tonic: e.target.value })}
        className="rounded border border-stone-800 bg-stone-900 px-2 py-1 text-xs text-stone-300"
      >
        {KEY_CHOICES.map((k) => (
          <option key={k} value={k}>{k}</option>
        ))}
      </select>
      <select
        value={value.mode}
        onChange={(e) => onChange({ ...value, mode: e.target.value as Mode })}
        className="rounded border border-stone-800 bg-stone-900 px-2 py-1 text-xs text-stone-300"
      >
        <option value="major">majeur</option>
        <option value="minor">mineur</option>
      </select>
    </div>
  );
}

function SectionEditor({
  section,
  song,
  sectionIndex,
  onMoveBar,
  onChange,
  onRemove,
}: {
  section: Section;
  song: SongData;
  sectionIndex: number;
  onMoveBar: (from: { s: number; b: number }, to: { s: number; b: number }) => void;
  onChange: (fn: (s: Section) => void) => void;
  onRemove?: () => void;
}) {
  const key = sectionKey(song, section);

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <input
          value={section.name}
          onChange={(e) => onChange((s) => void (s.name = e.target.value))}
          className="border-none bg-transparent text-sm font-medium text-stone-200 outline-none"
        />
        <label className="flex items-center gap-1.5 text-[11px] text-stone-600">
          <input
            type="checkbox"
            checked={!!section.key}
            onChange={(e) =>
              onChange((s) => void (s.key = e.target.checked ? { ...song.key } : null))
            }
            className="accent-stone-500"
          />
          eigen toonsoort
        </label>
        {section.key && (
          <KeyPicker value={section.key} onChange={(k) => onChange((s) => void (s.key = k))} />
        )}
        <span className="ml-auto flex gap-3 text-[11px] text-stone-600">
          <button onClick={() => onChange((s) => void s.bars.push(...makeBars(4)))} className="hover:text-stone-400">
            + 4 maten
          </button>
          {onRemove && (
            <button onClick={onRemove} className="hover:text-red-400">
              verwijder
            </button>
          )}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {section.bars.map((bar, bi) => (
          <BarCell
            key={bi}
            bar={bar}
            songKey={key}
            index={bi}
            sectionIndex={sectionIndex}
            onMoveBar={onMoveBar}
            onChange={(fn) => onChange((s) => fn(s.bars[bi]))}
            onRemove={() => onChange((s) => void s.bars.splice(bi, 1))}
          />
        ))}
      </div>
    </section>
  );
}

type BarValue = { chord: string; triad?: { inversion: Inversion; stringSet: StringSet } | null };

function BarCell({
  bar,
  songKey,
  index,
  sectionIndex,
  onMoveBar,
  onChange,
  onRemove,
}: {
  bar: BarValue;
  songKey: Key;
  index: number;
  sectionIndex: number;
  onMoveBar: (from: { s: number; b: number }, to: { s: number; b: number }) => void;
  onChange: (fn: (b: BarValue) => void) => void;
  onRemove: () => void;
}) {
  const [over, setOver] = useState(false);
  const [peek, setPeek] = useState(false);
  const chord = parseChord(bar.chord);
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
      className={`group relative rounded-md border bg-stone-900/40 p-2 transition ${
        over ? "border-emerald-600 bg-emerald-950/20" : "border-stone-800"
      }`}
    >
      <span
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/bar", JSON.stringify({ s: sectionIndex, b: index }));
          e.dataTransfer.effectAllowed = "move";
        }}
        title="Sleep om de volgorde te veranderen"
        className="absolute left-1 top-1 cursor-grab text-[11px] leading-none text-stone-700 opacity-0 transition group-hover:opacity-100 active:cursor-grabbing"
      >
        ⠿
      </span>
      <button
        onClick={onRemove}
        title="Maat verwijderen"
        className="absolute right-1 top-1 text-[11px] leading-none text-stone-700 opacity-0 transition hover:text-red-400 group-hover:opacity-100"
      >
        ×
      </button>
      <input
        value={bar.chord}
        onChange={(e) => onChange((b) => void (b.chord = e.target.value))}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        placeholder="sleep hier"
        className="w-full border-none bg-transparent text-center text-sm text-stone-100 outline-none placeholder:text-[10px] placeholder:text-stone-700"
      />
      <div
        className="relative mt-1 text-center text-[10px]"
        onMouseEnter={() => setPeek(true)}
        onMouseLeave={() => setPeek(false)}
      >
        {degree ? (
          <span
            className={`cursor-help ${degree.diatonic ? "text-stone-500" : "text-amber-600"}`}
          >
            {degree.numeral}
          </span>
        ) : (
          <span className="text-stone-800">·</span>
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

      {chord && (
        <div className="mt-2 border-t border-stone-800 pt-2">
          {bar.triad ? (
            <div className="flex items-start gap-2">
              <TriadDiagram shape={shape} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <select
                  value={bar.triad.inversion}
                  onChange={(e) =>
                    onChange((b) => void (b.triad!.inversion = Number(e.target.value) as Inversion))
                  }
                  className="rounded border border-stone-800 bg-stone-900 px-1 py-0.5 text-[10px] text-stone-400"
                >
                  {([0, 1, 2] as Inversion[]).map((i) => (
                    <option key={i} value={i}>{INVERSION_LABELS[i]}</option>
                  ))}
                </select>
                <select
                  value={bar.triad.stringSet}
                  onChange={(e) =>
                    onChange((b) => void (b.triad!.stringSet = e.target.value as StringSet))
                  }
                  className="rounded border border-stone-800 bg-stone-900 px-1 py-0.5 text-[10px] text-stone-400"
                >
                  {STRING_SETS_ORDER.map((s) => (
                    <option key={s} value={s}>snaren {s}</option>
                  ))}
                </select>
                <button
                  onClick={() => onChange((b) => void (b.triad = null))}
                  className="text-left text-[10px] text-stone-700 hover:text-stone-500"
                >
                  weg
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() =>
                onChange((b) => void (b.triad = { inversion: 0, stringSet: "1-3" }))
              }
              className="w-full text-[10px] text-stone-600 transition hover:text-stone-400"
            >
              + triad
            </button>
          )}
        </div>
      )}
    </div>
  );
}
