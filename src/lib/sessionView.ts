// Session View (docs/sessionview.md), zoals Ableton: clips in vakken (spoor x scène) die op de maat starten. De motor
// speelt gewoon een tijdlijn: `bakeLaunches` maakt van de starts tijdlijn-inhoud, en arrangement record legt precies die
// rekensom vast. Geen React: scripts/verify-sessionview.ts.

import type { MidiClip } from "./midi";
import { clearClipsIn, clearRegionsIn, cropRegion, placeClip } from "./rangeEdit";
import { place, regionEnd, type Region, type RegionTime } from "./regions";
import type { SongData } from "./song";
import type { TimeMap } from "./tempoMap";

export interface Scene {
  id: string;
  name: string;
}
/** Een clip in een vak: een region of een MIDI-blok, met de lengte van de lus in hele maten. */
export type SessionClip =
  | { id: string; name: string; kind: "audio"; region: Region; bars: number }
  | { id: string; name: string; kind: "midi"; clip: MidiClip; bars: number };
export interface Session {
  scenes: Scene[];
  /** Per spoor, per scène de clip. */
  slots: Record<string, Record<string, SessionClip>>;
}
/** Een start: op maat `at` speelt `track` de clip van `scene`, of niets (`scene` null: stoppen), of weer zijn tijdlijn
 * (`scene` "arrangement"). */
export interface Launch {
  track: string;
  scene: string | null;
  at: number;
}
export const ARRANGEMENT = "arrangement";

const EPS = 1e-9;

/** De volgende maat vanaf `pos` (een start valt nooit op wat al klinkt); stilstaand: de maat van de cursor zelf. */
export function nextBar(pos: number, playing: boolean): number {
  if (!playing) return Math.max(0, Math.floor(pos + EPS));
  return Math.floor(pos + EPS) + 1;
}

export const emptySession = (): Session => ({ scenes: [{ id: "s1", name: "1" }], slots: {} });

/** Een region of MIDI-blok als clip: in hele maten (minstens één). */
export function clipFromRegion(id: string, name: string, r: Region, rt: RegionTime): SessionClip {
  const bars = Math.max(1, Math.ceil(regionEnd(r, rt) - r.start - 1e-6));
  return { id, name, kind: "audio", region: { ...r, start: 0 }, bars };
}
export function clipFromMidi(id: string, name: string, c: MidiClip): SessionClip {
  return { id, name, kind: "midi", clip: { ...c, start: 0 }, bars: Math.max(1, Math.ceil(c.bars - 1e-6)) };
}

/** Het eerste lege vak van een spoor (een nieuwe scène als alles vol is). Geeft de scène-id. */
export function firstFree(s: Session, track: string, newScene: () => Scene): string {
  for (const sc of s.scenes) if (!s.slots[track]?.[sc.id]) return sc.id;
  const sc = newScene();
  s.scenes.push(sc);
  return sc.id;
}

/** De starts van één spoor op volgorde; per maat telt de laatste. */
function perTrack(launches: readonly Launch[]): Map<string, Launch[]> {
  const out = new Map<string, Launch[]>();
  for (const l of launches) out.set(l.track, [...(out.get(l.track) ?? []).filter((x) => Math.abs(x.at - l.at) > EPS), l].sort((a, b) => a.at - b.at));
  return out;
}

/**
 * De starts als tijdlijn tot maat `until`: vanaf elke start wordt het spoor leeggemaakt tot de volgende start (of
 * `until`) en de clip erin herhaald. Een start terug naar de tijdlijn laat de tijdlijn vanaf daar staan. Bewerkt een kopie.
 */
export function bakeLaunches(song: SongData, launches: readonly Launch[], until: number, rt: RegionTime, map: TimeMap, newId: () => string): SongData {
  if (!launches.length) return song;
  const d: SongData = { ...song, regions: { ...(song.regions ?? {}) }, midiClips: { ...(song.midiClips ?? {}) }, drumClips: { ...(song.drumClips ?? {}) } };
  const slots = song.session?.slots ?? {};
  for (const [track, list] of perTrack(launches)) {
    list.forEach((l, i) => {
      const from = l.at;
      const to = Math.min(until, list[i + 1]?.at ?? until);
      if (to <= from + EPS || l.scene === ARRANGEMENT) return;
      d.regions![track] = clearRegionsIn(d.regions![track] ?? [], from, to, rt, newId);
      d.midiClips![track] = clearClipsIn(d.midiClips![track] ?? [], from, to, map, newId);
      d.drumClips![track] = clearClipsIn(d.drumClips![track] ?? [], from, to, map, newId);
      const c = l.scene ? slots[track]?.[l.scene] : undefined;
      if (!c) return;
      for (let at = from; at < to - EPS; at += c.bars) {
        if (c.kind === "audio") {
          const r = cropRegion({ ...c.region, id: newId(), start: at }, at, Math.min(to, at + c.bars), rt);
          if (r) d.regions![track] = place(d.regions![track], r, rt);
        } else {
          const bars = Math.min(c.clip.bars, to - at, c.bars);
          d.midiClips![track] = placeClip(d.midiClips![track] ?? [], { ...structuredClone(c.clip), id: newId(), start: at, bars }, map);
        }
      }
    });
  }
  return d;
}

/** Wat elk spoor nu speelt op maat `at`: de scène-id, null (gestopt) of undefined (zijn tijdlijn). */
export function playingAt(launches: readonly Launch[], at: number): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [track, list] of perTrack(launches)) {
    const cur = [...list].reverse().find((l) => l.at <= at + EPS);
    if (cur && cur.scene !== ARRANGEMENT) out[track] = cur.scene;
  }
  return out;
}
