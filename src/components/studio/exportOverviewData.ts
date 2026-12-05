// Wat het overzicht in het exportvenster tekent (ExportOverview.tsx): per zichtbaar spoor de regions (met hun
// golfvorm) en MIDI- en drumblokken, de delen, de markers en de tempokaart. Gemaakt in EditWindow met useMemo, zodat
// de golfvormen maar één keer worden opgehaald zolang het project niet verandert.

import type { Take } from "@/db/schema";
import { sectionSpans } from "@/lib/exportPlan";
import { markerColor } from "@/lib/markers";
import { regionEnd, regionsOf, type RegionTime } from "@/lib/regions";
import type { SongData, TrackSpec } from "@/lib/song";
import type { TimeMap } from "@/lib/tempoMap";
import { rangePeaks } from "@/lib/wavePeaks";
import type { OverviewData, OverviewRow } from "./ExportOverview";

export function buildExportOverview(a: {
  data: SongData;
  takes: Take[];
  tracks: TrackSpec[];
  firstTrackId: string;
  rtime: RegionTime;
  tmap: TimeMap;
  end: number;
  colorOf(id: string): string;
}): OverviewData {
  const { data, takes, tmap } = a;
  const byId = new Map(takes.map((t) => [t.id, t]));
  const rows: OverviewRow[] = [];
  for (const tr of a.tracks) {
    const items: OverviewRow["items"] = [];
    for (const r of regionsOf(data, takes, tr.id, a.firstTrackId)) {
      const take = byId.get(r.takeId);
      const to = regionEnd(r, a.rtime);
      if (!(to > r.start)) continue;
      items.push({ from: r.start, to, peaks: take && !r.mute ? (n) => rangePeaks(take, r.offset, r.offset + r.length, n) : undefined });
    }
    for (const c of [...(data.drumClips?.[tr.id] ?? []), ...(data.midiClips?.[tr.id] ?? [])]) items.push({ from: c.start, to: c.start + c.bars });
    if (items.length) rows.push({ id: tr.id, color: a.colorOf(tr.id), items });
  }
  const spans = sectionSpans(data);
  return {
    end: a.end,
    rows,
    sections: spans.map((s, i) => ({ ...s, name: data.sections[i].name || `${i + 1}` })),
    markers: (data.markers ?? []).map((m) => ({ at: m.at, name: m.name || `${m.num}`, color: markerColor(m) })),
    secAt: (bar) => tmap.sec(bar),
    barAt: (sec) => tmap.bar(sec),
    label: (bar) => {
      const p = tmap.bbt(bar + 1e-6);
      return p.beat === 1 && p.tick < 10 ? `${p.bar}` : `${p.bar}.${p.beat}`;
    },
  };
}
