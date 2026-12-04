// Versies van het project (docs/versions.md, stap 5 van de lijst na docs/gaten.md): de eerdere versies die een
// projectmap in `Session File Backups` bewaart (crate ohmydaw-project, elke vijf minuten, twintig stuks) als lijst in het
// scherm, en er een terugzetten. Zonder React, zodat scripts/verify-versions.ts het narekent.

import type { SongData } from "./song";

export interface ProjectVersion {
  /** Bestandsnaam in `Session File Backups`. */
  name: string;
  /** Gemaakt op, milliseconden sinds 1970. */
  modified: number;
  bytes: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** "Today 15:02", "Yesterday 09:10", "4 Dec 15:02", een ander jaar erbij: "4 Dec 2025 15:02". In lokale tijd. */
export function versionLabel(ms: number, now: number): string {
  const d = new Date(ms);
  const n = new Date(now);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86400000);
  if (diff === 0) return `Today ${time}`;
  if (diff === 1) return `Yesterday ${time}`;
  const year = d.getFullYear() === n.getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year} ${time}`;
}

/** Wat een versie in het kort is: aantal sporen en regions, voor naast de lijst. */
export function versionSummary(data: SongData): { tracks: number; regions: number } {
  const tracks = (data.tracks ?? []).filter((t) => !t.hidden).length;
  const regions = Object.values(data.regions ?? {}).reduce((n, l) => n + l.length, 0);
  return { tracks, regions };
}

/**
 * Een oude versie terugzetten: alles uit de versie, behalve hoe het venster erbij staat (`studio`: zoom, cursor,
 * panelen blijven zoals ze nu zijn). Een versie zonder `studio` houdt die van nu ook.
 */
export function restoreData(now: SongData, old: SongData): SongData {
  const out = { ...old } as SongData;
  if (now.studio) out.studio = now.studio;
  else delete out.studio;
  return out;
}
