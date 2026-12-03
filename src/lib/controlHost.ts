// Waar MIDI-bediening (MidiControl.tsx) de studio vindt: de sporen met hun stand, en de
// handelingen. Het Edit-venster meldt zich hier (EditWindow.tsx, zoek `setControlHost`); de
// handelingen zijn dezelfde als die van het losse Mix-venster (MixAction), zodat elke knop
// werkt of je nu Edit of Mix voor je hebt.

import type { MixAction, RemoteStrip } from "./mixLink";

export interface HostStrip extends RemoteStrip {
  selected?: boolean;
}

export interface ControlHost {
  /** Echte sporen in schermvolgorde (geen Click), en de master apart. */
  strips(): HostStrip[];
  master(): HostStrip | null;
  act(a: MixAction): void;
  select(id: string): void;
  sendDb(strip: string, send: string, db: number): void;
  tempo(): number;
  setTempo(bpm: number): void;
  transport(): { playing: boolean; recording: boolean; loop: boolean; click: boolean };
  /** De plek van de playhead als maat, tel en tick (voor het display van een paneel). */
  bbt(): { bar: number; beat: number; tick: number };
  /** Tempo, start en stop van een externe klok overnemen. */
  play(): void;
  stop(): void;
}

let host: ControlHost | null = null;
export const setControlHost = (h: ControlHost | null) => void (host = h);
export const controlHost = () => host;
