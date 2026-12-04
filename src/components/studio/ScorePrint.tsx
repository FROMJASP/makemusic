// Afdrukken en PDF (stap 8 van docs/notatie.md): de notatie van alle partijen op A4, met de titel bovenaan, elke partij
// op een nieuwe pagina met zijn naam, en per regel zoveel maten als er passen (uitgevuld, pages.ts). Elk systeem tekent
// ScoreEditor in zijn afdrukstand. De pagina's verdeelt de printfunctie zelf (`@media print` in score.css: een systeem
// breekt nooit). In de app opent het printvenster van het systeem (commando `print_window`, daar zit ook "Bewaar als
// PDF" in); anders `window.print`. Geen eigen vensters of vragen.

import { createRoot } from "react-dom/client";
import type { StudioDict } from "@/i18n/studio";
import type { SongData } from "@/lib/song";
import type { MidiClip, Note } from "@/lib/midi";
import type { RollView } from "@/lib/rollView";
import type { TrackScore as SongTrackScore } from "@/lib/notation/score";
import { timeMap } from "@/lib/tempoMap";
import { keyAtBeat, keySegments } from "@/lib/keySnap";
import { clipBars, keySigSteps } from "@/lib/notation/layout";
import { breakSystems, printPpq } from "@/lib/notation/pages";
import { songToXml } from "@/lib/notation/songXml";
import { hasEngine } from "@/lib/engine";
import { ScoreEditor } from "./ScoreEditor";

const SP = 10;
/** Schaal op papier: een notenbalk van 40 eenheden wordt 28 CSS-pixels, ruim 7 mm. */
export const PRINT_SCALE = 0.7;
/** Breedte van de tekst op A4 (210 mm min twee keer 15 mm marge, in CSS-pixels) in eenheden van de notatie. */
export const PRINT_WIDTH = Math.floor((((210 - 30) / 25.4) * 96) / PRINT_SCALE);

export interface PrintPart {
  id: string;
  name: string;
  clip: MidiClip;
  /** De notatie-instellingen (een drumkit krijgt de percussiebalk). */
  score: SongTrackScore;
  systems: { from: number; to: number; ppq: number }[];
}

/** De partijen van een stuk met hun systemen (alles wat een notatie kan hebben: MIDI-blokken, een drumkit met zijn patronen). */
export function printParts(d: SongData, title: string): PrintPart[] {
  const inp = songToXml(d, title);
  if (!inp) return [];
  const map = timeMap(d);
  const keys = keySegments(d, { start: 0, offset: 0 }, map);
  // Tot en met de laatste maat met muziek (van alle partijen samen), niet de lege maten van het project erachter.
  const end = Math.max(0, ...inp.parts.flatMap((p) => p.notes.map((n) => n.start + n.length)));
  const barCount = Math.max(1, inp.bars.filter((b) => b.start < end - 1e-9).length);
  return inp.parts.map((p) => {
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
      ...(n.slash ? { slash: true } : {}),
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
        sig: drums ? 0 : keySigSteps(k, "treble").steps.length,
        keyNew: !prev || prev.tonic !== k.tonic || prev.mode !== k.mode,
        meterNew: i === 0 || bars[i - 1].num !== b.num || bars[i - 1].den !== b.den,
      };
    });
    const shortest = Math.min(1, ...notes.map((n) => n.length).filter((l) => l >= 1 / 32 - 1e-9));
    // Binnen het systeem begint de eerste maat op SP en houdt de laatste SP over.
    const systems = breakSystems(spans, PRINT_WIDTH - 2 * SP, printPpq(shortest, SP), SP);
    return { id: p.id, name: p.name, clip, score: p.score ?? {}, systems };
  });
}

function ScorePages({ d, title, s, parts }: { d: SongData; title: string; s: StudioDict; parts: PrintPart[] }) {
  const map = timeMap(d);
  const keys = keySegments(d, { start: 0, offset: 0 }, map);
  const follow = { current: null };
  const view = {} as RollView;
  return (
    <>
      {parts.map((p, pi) => {
        const track = d.tracks?.find((t) => t.id === p.id);
        if (!track) return null;
        return (
          <section key={p.id} className="scpart">
            {pi === 0 ? <h1 className="sctitle">{title}</h1> : null}
            <div className="scpartname">{p.name}</div>
            {p.systems.map((sy) => (
              <div key={sy.from} className="scsysrow">
                <ScoreEditor
                  track={{ ...track, score: p.score }}
                  clip={p.clip}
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
                  print={{ ...sy, scale: PRINT_SCALE }}
                />
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}

let last: { root: ReturnType<typeof createRoot>; host: HTMLElement } | null = null;

/** Zet de notatie klaar om af te drukken en opent de printfunctie. False als er niets af te drukken is. */
export async function printScore(d: SongData, title: string, s: StudioDict): Promise<boolean> {
  const parts = printParts(d, title).filter((p) => p.clip.notes.length);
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
  root.render(<ScorePages d={d} title={title} s={s} parts={parts} />);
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
