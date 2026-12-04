// Van een project naar MusicXML en terug (stap 4 van docs/notatie.md): welke sporen, welke maten, welk tempo. Het
// schrijven en lezen zelf staat in musicxml.ts; dit bestand kent het project.

import { audibleNotes, playsKit, type MidiClip, type Note } from "../midi";
import type { SongData } from "../song";
import { totalBars } from "../song";
import { timeMap } from "../tempoMap";
import { keyAtBeat, keySegments } from "../keySnap";
import { patternScoreNotes } from "./drums";
import type { XmlIn, XmlNote, XmlOut, XmlPartOut } from "./musicxml";

/**
 * Alle sporen met MIDI-blokken als parts; een spoor met de drumkit als percussiebalk, met zijn patroonblokken erbij
 * (elke slag een zestiende). Null als er geen noten zijn.
 */
export function songToXml(d: SongData, title: string): XmlIn | null {
  const map = timeMap(d);
  const parts: XmlIn["parts"] = [];
  let lastBar = totalBars(d);
  for (const tr of d.tracks ?? []) {
    const clips: MidiClip[] = d.midiClips?.[tr.id] ?? [];
    const kit = playsKit(tr, d) || (tr.kind === "drums" && !!tr.drums);
    const patterns = kit && tr.drums ? (d.drumClips?.[tr.id] ?? []) : [];
    if (!clips.length && !patterns.length) continue;
    const notes: XmlNote[] = [];
    if (patterns.length && tr.drums) {
      // Op het raster van zestienden (zonder swing), tot de volgende slag in de stem (drums.ts).
      patternScoreNotes(tr.drums, patterns, map).forEach((h) => notes.push(h));
      for (const c of patterns) lastBar = Math.max(lastBar, Math.ceil(c.start + c.bars - 1e-9));
    }
    for (const c of clips) {
      const base = map.qAt(c.start);
      const byId = new Map(c.notes.map((n) => [n.id, n]));
      for (const n of audibleNotes(c, map)) {
        const o = byId.get(n.id);
        notes.push({
          // Aliassen delen noot-id's: het blok erbij maakt ze uniek.
          id: `${c.id}.${n.id}`,
          pitch: n.pitch,
          start: base + n.start,
          length: n.length,
          vel: n.vel,
          ...(o?.spell !== undefined ? { spell: o.spell } : {}),
          ...(o?.tab ? { tab: o.tab } : {}),
          ...(o?.voice === 1 || o?.voice === 2 ? { voice: o.voice } : {}),
          ...(o?.art ? { art: o.art } : {}),
          ...(o?.lyric ? { lyric: o.lyric } : {}),
          ...(o?.verses?.length ? { verses: o.verses } : {}),
          ...(o?.accShow ? { accShow: o.accShow } : {}),
          ...(o?.slash ? { slash: true } : {}),
        });
      }
      lastBar = Math.max(lastBar, Math.ceil(c.start + c.bars - 1e-9));
    }
    notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    const score = kit && !tr.score?.staff ? { ...tr.score, staff: "drums" as const } : tr.score;
    if (notes.length) parts.push({ id: tr.id, name: tr.name || "Track", notes, score, ...(tr.artMap ? { artMap: tr.artMap } : {}) });
  }
  if (!parts.length) return null;
  const bars = Array.from({ length: Math.max(1, lastBar) }, (_, b) => ({ start: map.qAt(b), len: map.quartersIn(b), ...map.meterAt(b) }));
  const segs = keySegments(d, { start: 0, offset: 0 }, map);
  const tempos = [{ q: 0, bpm: d.bpm ?? 120 }, ...(d.tempos ?? []).filter((t) => !t.ramp).map((t) => ({ q: map.qAt(t.bar), bpm: t.bpm }))];
  return { title: title || "Score", bars, keyAt: (q) => keyAtBeat(segs, Math.max(0, q)), tempos, parts };
}

/** De noten van een part als noten van een MIDI-blok (nieuwe id's, de spelling en tab uit het bestand mee). */
export function partNotes(part: XmlPartOut, newId: () => string): Note[] {
  return part.notes.map((n) => ({
    id: newId(),
    pitch: n.pitch,
    start: n.start,
    length: n.length,
    vel: n.vel ?? 90,
    ...(n.spell !== undefined ? { spell: n.spell } : {}),
    ...(n.tab ? { tab: n.tab } : {}),
    ...(n.voice === 2 ? { voice: 2 } : {}),
    ...(n.lyric ? { lyric: n.lyric } : {}),
    ...(n.verses?.length ? { verses: n.verses } : {}),
    ...(n.slash ? { slash: true } : {}),
    ...(n.accShow ? { accShow: n.accShow } : {}),
  }));
}

/** Een leeg project neemt tempo, maatsoort en toonsoort van het bestand over. */
export function adoptXmlTiming(d: SongData, sc: XmlOut): void {
  if (sc.bpm && sc.bpm > 0) d.bpm = sc.bpm;
  if (sc.meters.length) d.meters = sc.meters.map((m) => ({ bar: m.bar, num: m.num, den: m.den }));
  if (sc.keys.length) d.key = sc.keys[0].key;
}

/** Of er nog niets in het project staat (dan mag het bestand tempo en maatsoort bepalen). */
export const isEmptySong = (d: SongData) =>
  !Object.values(d.midiClips ?? {}).some((l) => l.length) && !Object.values(d.regions ?? {}).some((l) => l?.length);

