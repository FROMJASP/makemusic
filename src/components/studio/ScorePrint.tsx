// Afdrukken en PDF (stap 8 van docs/notatie.md): op A4 eerst de partituur (alle partijen samen per systeem, met een
// accolade en de namen links), dan elke partij los op een nieuwe pagina met titel en naam; per regel zoveel maten als er
// passen (uitgevuld, pages.ts). Elk systeem tekent ScoreEditor in zijn afdrukstand. De pagina's verdelen we zelf
// (`paginate`): eerst alles verborgen tekenen en de hoogtes lezen, dan per pagina een vak met het paginanummer onderaan
// (`@page`-randen kent de webweergave van de Mac-app niet). In de app opent het printvenster van het systeem (commando
// `print_window`, daar zit ook "Bewaar als PDF" in); anders `window.print`. Geen eigen vensters of vragen.

import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { StudioDict } from "@/i18n/studio";
import type { SongData } from "@/lib/song";
import type { MidiClip, Note } from "@/lib/midi";
import type { RollView } from "@/lib/rollView";
import type { TrackScore as SongTrackScore } from "@/lib/notation/score";
import { timeMap } from "@/lib/tempoMap";
import { keyAtBeat, keySegments } from "@/lib/keySnap";
import { clipBars, keySigSteps } from "@/lib/notation/layout";
import { breakSystems, paginate, printPpq, type PageItem } from "@/lib/notation/pages";
import { songToXml } from "@/lib/notation/songXml";
import { hasEngine } from "@/lib/engine";
import { ScoreEditor } from "./ScoreEditor";

const SP = 10;
/** Schaal op papier: een notenbalk van 40 eenheden wordt 28 CSS-pixels, ruim 7 mm. */
export const PRINT_SCALE = 0.7;
/** Breedte van de tekst op A4 (210 mm min twee keer 15 mm marge, in CSS-pixels) in eenheden van de notatie. */
export const PRINT_WIDTH = Math.floor((((210 - 30) / 25.4) * 96) / PRINT_SCALE);

/** Hoogte van een pagina in CSS-pixels: A4 (297 mm) min twee keer 15 mm marge, iets eronder zodat afronden nooit een
 *  lege pagina geeft. */
export const PAGE_H = 1000;
/** Onderaan elke pagina: het paginanummer. */
const FOOT_H = 30;
const TITLE_H = 54;
const NAME_H = 26;
/** Ruimte onder een systeem en tussen de partijen in een systeem van de partituur. */
const SYS_GAP = 10;
const PART_GAP = 6;
/** Ruimte voor de namen links in de partituur, in eenheden van de notatie: het eerste systeem met de hele naam, daarna kort. */
const NAME_W = 10 * SP;
const SHORT_W = 7 * SP;

export interface PrintPart {
  id: string;
  name: string;
  clip: MidiClip;
  /** De notatie-instellingen (een drumkit krijgt de percussiebalk). */
  score: SongTrackScore;
  systems: { from: number; to: number; ppq: number }[];
}

/** Een systeem van de partituur: dezelfde maten voor alle partijen, `first` met de hele namen. */
export interface FullSystem {
  from: number;
  to: number;
  ppq: number;
  first: boolean;
}

/** Korte naam voor de partituur na het eerste systeem: tot vijf letters heel, anders drie en een punt. */
export const shortName = (name: string) => (name.length <= 5 ? name : `${name.slice(0, 3).trimEnd()}.`);

/** De partijen van een stuk met hun systemen (alles wat een notatie kan hebben: MIDI-blokken, een drumkit met zijn
 *  patronen), en de systemen van de partituur (alleen met meer dan één partij). */
export function printLayout(d: SongData, title: string): { parts: PrintPart[]; full: FullSystem[] } {
  const inp = songToXml(d, title);
  if (!inp) return { parts: [], full: [] };
  const map = timeMap(d);
  const keys = keySegments(d, { start: 0, offset: 0 }, map);
  // Tot en met de laatste maat met muziek (van alle partijen samen), niet de lege maten van het project erachter.
  const end = Math.max(0, ...inp.parts.flatMap((p) => p.notes.map((n) => n.start + n.length)));
  const barCount = Math.max(1, inp.bars.filter((b) => b.start < end - 1e-9).length);
  const shortestOf = (notes: Note[]) => Math.min(1, ...notes.map((n) => n.length).filter((l) => l >= 1 / 32 - 1e-9));
  let spansAll: { len: number; sig: number; keyNew: boolean; meterNew: boolean }[] = [];
  const parts = inp.parts
    .map((p) => {
      const notes: Note[] = p.notes.map((n) => ({
        id: n.id,
        pitch: n.pitch,
        start: n.start,
        length: n.length,
        vel: n.vel ?? 90,
        ...(n.spell !== undefined ? { spell: n.spell } : {}),
        ...(n.tab ? { tab: n.tab } : {}),
        ...(n.voice ? { voice: n.voice } : {}),
        ...(n.art ? { art: n.art } : {}),
        ...(n.lyric ? { lyric: n.lyric } : {}),
        ...(n.verses?.length ? { verses: n.verses } : {}),
        ...(n.slash ? { slash: true } : {}),
        ...(n.accShow ? { accShow: n.accShow } : {}),
      }));
      const clip: MidiClip = { id: `print-${p.id}`, start: 0, bars: barCount, offset: 0, notes };
      const bars = clipBars(clip, map);
      const drums = p.score?.staff === "drums";
      const keyOf = (i: number) => keyAtBeat(keys, Math.max(0, bars[i].start));
      const spans = bars.map((b, i) => {
        const k = keyOf(i);
        const prev = i ? keyOf(i - 1) : null;
        return {
          len: b.len,
          sig: keySigSteps(k, "treble").steps.length,
          keyNew: !prev || prev.tonic !== k.tonic || prev.mode !== k.mode,
          meterNew: i === 0 || bars[i - 1].num !== b.num || bars[i - 1].den !== b.den,
        };
      });
      spansAll = spans;
      // Binnen het systeem begint de eerste maat op SP en houdt de laatste SP over. Een drumbalk heeft geen voortekening.
      const systems = breakSystems(drums ? spans.map((x) => ({ ...x, sig: 0 })) : spans, PRINT_WIDTH - 2 * SP, printPpq(shortestOf(notes), SP), SP);
      return { id: p.id, name: p.name, clip, score: p.score ?? {}, systems };
    })
    .filter((p) => p.clip.notes.length);
  if (parts.length < 2) return { parts, full: [] };
  // De partituur: maten even breed in alle partijen, de kortste noot van allemaal; links ruimte voor de namen.
  const ppq = printPpq(shortestOf(parts.flatMap((p) => p.clip.notes)), SP);
  const first = breakSystems(spansAll, PRINT_WIDTH - NAME_W - 2 * SP, ppq, SP)[0];
  const rest = breakSystems(spansAll.slice(first.to), PRINT_WIDTH - SHORT_W - 2 * SP, ppq, SP);
  return {
    parts,
    full: [{ ...first, first: true }, ...rest.map((x) => ({ from: x.from + first.to, to: x.to + first.to, ppq: x.ppq, first: false }))],
  };
}

/** De partijen alleen (zoals vroeger). */
export const printParts = (d: SongData, title: string) => printLayout(d, title).parts;

type Block =
  | { kind: "title"; section: string }
  | { kind: "name"; section: string; part: PrintPart }
  | { kind: "sys"; section: string; part: PrintPart; sys: { from: number; to: number; ppq: number } }
  | { kind: "full"; section: string; sys: FullSystem };

/** Wat er in een vak gemeten is: per notatie zijn hoogte en de bovenste en onderste lijn. */
type Measured = { h: number; st: number; sb: number }[];

function ScorePages({ d, title, s, parts, full }: { d: SongData; title: string; s: StudioDict; parts: PrintPart[]; full: FullSystem[] }) {
  const map = timeMap(d);
  const keys = keySegments(d, { start: 0, offset: 0 }, map);
  const follow = { current: null };
  const view = {} as RollView;
  const host = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Measured[] | null>(null);

  const blocks: Block[] = [];
  if (full.length) {
    blocks.push({ kind: "title", section: "score" });
    full.forEach((sys) => blocks.push({ kind: "full", section: "score", sys }));
  }
  parts.forEach((part) => {
    blocks.push({ kind: "title", section: part.id }, { kind: "name", section: part.id, part });
    part.systems.forEach((sys) => blocks.push({ kind: "sys", section: part.id, part, sys }));
  });

  const editor = (part: PrintPart, sys: { from: number; to: number; ppq: number }, align: boolean) => {
    const track = d.tracks?.find((t) => t.id === part.id);
    if (!track) return null;
    return (
      <ScoreEditor
        key={part.id}
        track={{ ...track, score: part.score }}
        clip={part.clip}
        s={s}
        float={null}
        followRef={follow}
        onFloat={() => {}}
        onNotes={() => {}}
        onScore={() => {}}
        onClose={() => {}}
        keys={keys}
        map={map}
        view={view}
        onView={() => {}}
        print={{ ...sys, scale: PRINT_SCALE, align }}
      />
    );
  };

  // Eerst alles één keer tekenen (verborgen) en per vak de hoogtes en lijnen lezen.
  useLayoutEffect(() => {
    if (measured || !host.current) return;
    const out = [...host.current.querySelectorAll<HTMLElement>(":scope > [data-block]")].map((el) =>
      [...el.querySelectorAll<SVGSVGElement>("svg.scsys")].map((v) => ({
        h: Number(v.getAttribute("height")),
        st: Number(v.dataset.st),
        sb: Number(v.dataset.sb),
      })),
    );
    setMeasured(out);
  }, [measured]);

  const fullW = (sys: FullSystem) => ((sys.first ? NAME_W : SHORT_W) * PRINT_SCALE);
  const render = (b: Block, m: Measured | null) => {
    if (b.kind === "title") return <h1 className="sctitle" style={{ height: TITLE_H }}>{title}</h1>;
    if (b.kind === "name") return <div className="scpartname" style={{ height: NAME_H }}>{b.part.name}</div>;
    if (b.kind === "sys") return <div className="scsysrow">{editor(b.part, b.sys, false)}</div>;
    // Partituur: de partijen onder elkaar, links de namen en de accolade over alle balken, een streep aan het begin.
    const nw = fullW(b.sys);
    const tops: number[] = [];
    let y = 0;
    (m ?? []).forEach((x) => {
      tops.push(y);
      y += x.h + PART_GAP;
    });
    const first = m?.[0];
    const lastI = (m?.length ?? 0) - 1;
    const yTop = first ? first.st : 0;
    const yBot = m && lastI >= 0 ? tops[lastI] + m[lastI].sb : 0;
    const x0 = nw + SP * PRINT_SCALE;
    return (
      <div className="scfull" data-from={b.sys.from} data-to={b.sys.to}>
        {parts.map((part, i) => (
          <div key={part.id} className="scfullpart" style={{ paddingLeft: nw, marginBottom: i < parts.length - 1 ? PART_GAP : 0 }}>
            {m ? (
              <div className="scfullname" style={{ width: nw - 8, top: (m[i]?.st + m[i]?.sb) / 2 }}>
                {b.sys.first ? part.name : shortName(part.name)}
              </div>
            ) : null}
            {editor(part, b.sys, true)}
          </div>
        ))}
        {m && first ? (
          <svg className="scbrace" width={x0 + 2} height={yBot + 8} style={{ top: 0, left: 0 }}>
            <path d={`M${x0} ${yTop}V${yBot}`} className="scbarall" />
            <path d={`M${x0 - 6} ${yTop - 4}V${yBot + 4}`} className="scbracket" />
            <path d={`M${x0 - 7.5} ${yTop - 4}Q${x0 - 2} ${yTop - 5} ${x0 + 3} ${yTop - 9}`} className="schook" />
            <path d={`M${x0 - 7.5} ${yBot + 4}Q${x0 - 2} ${yBot + 5} ${x0 + 3} ${yBot + 9}`} className="schook" />
          </svg>
        ) : null}
      </div>
    );
  };

  if (!measured)
    return (
      <div ref={host}>
        {blocks.map((b, i) => (
          <div key={i} data-block={i}>
            {render(b, null)}
          </div>
        ))}
      </div>
    );

  const items: PageItem[] = blocks.map((b, i) => {
    const m = measured[i] ?? [];
    const h =
      b.kind === "title" ? TITLE_H : b.kind === "name" ? NAME_H : m.reduce((a, x) => a + x.h, 0) + PART_GAP * Math.max(0, m.length - 1) + SYS_GAP;
    return { h, newPage: i === 0 || b.section !== blocks[i - 1].section, keepNext: b.kind === "title" || b.kind === "name" };
  });
  const pages = paginate(items, PAGE_H - FOOT_H);
  const numbers = new Map<string, number>();
  return (
    <>
      {pages.map((pg, pi) => {
        const section = blocks[pg[0]].section;
        const n = (numbers.get(section) ?? 0) + 1;
        numbers.set(section, n);
        const part = parts.find((p) => p.id === section);
        return (
          <div key={pi} className="scpage" data-section={section} style={{ height: PAGE_H }}>
            {pg.map((i) => (
              <div key={i} data-block={i} style={{ marginBottom: blocks[i].kind === "sys" || blocks[i].kind === "full" ? SYS_GAP : 0 }}>
                {render(blocks[i], measured[i])}
              </div>
            ))}
            <div className="scpageno" style={{ height: FOOT_H }}>
              {part ? `${part.name} · ${n}` : n}
            </div>
          </div>
        );
      })}
    </>
  );
}

let last: { root: ReturnType<typeof createRoot>; host: HTMLElement } | null = null;

/** Zet de notatie klaar om af te drukken en opent de printfunctie. False als er niets af te drukken is. */
export async function printScore(d: SongData, title: string, s: StudioDict): Promise<boolean> {
  const { parts, full } = printLayout(d, title);
  if (!parts.length) return false;
  if (last) {
    last.root.unmount();
    last.host.remove();
  }
  const host = document.createElement("div");
  host.className = "scoreprint";
  document.body.appendChild(host);
  const root = createRoot(host);
  last = { root, host };
  root.render(<ScorePages d={d} title={title} s={s} parts={parts} full={full} />);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await document.fonts.ready;
  // Het printvenster van het systeem loopt los van deze pagina: de bladzijden blijven (verborgen) staan tot de volgende keer.
  if (hasEngine()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("print_window");
      return true;
    } catch {
      // Een app van voor dit commando: de printfunctie van de webweergave.
    }
  }
  window.print();
  return true;
}
