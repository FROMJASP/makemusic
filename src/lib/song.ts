import { Key } from "./theory";
import { Inversion, StringSet } from "./fretboard";

export interface Bar {
  chord: string;
  /** Optionele tweede partij: hetzelfde akkoord als triad-greep. */
  triad?: { inversion: Inversion; stringSet: StringSet } | null;
}

export interface Section {
  id: string;
  name: string;
  /** De tekst bij dit deel. */
  lyrics?: string;
  /** Alleen gezet als deze sectie in een andere toonsoort staat dan de song. */
  key?: Key | null;
  bars: Bar[];
}

export interface SongData {
  key: Key;
  /** Tempo voor het afspelen. */
  bpm?: number;
  /** De gekozen metgezel(len) van de quest, als toonsoort. */
  questKeys?: Key[];
  sections: Section[];
  /** Wat viel je op tijdens het maken? Dit is waar het leren blijft hangen. */
  reflection?: string;
}

export function emptySong(key: Key, names: { verse: string; chorus: string }): SongData {
  return {
    key,
    sections: [
      { id: "verse", name: names.verse, bars: bars(4) },
      { id: "chorus", name: names.chorus, bars: bars(4) },
    ],
  };
}

export function bars(n: number): Bar[] {
  return Array.from({ length: n }, () => ({ chord: "", triad: null }));
}

export function sectionKey(song: SongData, section: Section): Key {
  return section.key ?? song.key;
}
