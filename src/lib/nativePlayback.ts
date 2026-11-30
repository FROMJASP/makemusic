"use client";

// Afspelen via de geluidsmotor van de desktop-app (engine/, Rust) in plaats
// van via de browser. Stap 1: audiosporen met hun regions, het mengpaneel
// (fader, pan, dempen, solo, master) en de klik. Drums, de akkoordbegeleiding
// en de effecten in de inserts zitten nog niet in de motor.
//
// Het geluid van een take wordt hier uitgepakt op de samplerate van de motor
// en één keer doorgegeven; daarna heeft de motor het in zijn geheugen.

import { useCallback, useSyncExternalStore } from "react";
import { engine, hasEngine } from "@/lib/engine";
import { getTake } from "@/lib/takeStore";

const KEY = "ohmydaw-native-playback";
const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
let wanted: boolean | null = null;
const snapshot = () => (wanted ??= read());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Of de studio via de motor afspeelt. Alleen in de desktop-app; in de browser altijd nee. */
export function useNativePlayback(): [boolean, boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, snapshot, () => false);
  const available = useSyncExternalStore(subscribe, hasEngine, () => false);
  const set = useCallback((v: boolean) => {
    wanted = v;
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {
      // geldt dan alleen nu
    }
    listeners.forEach((fn) => fn());
  }, []);
  return [on && available, available, set];
}

/** De motor aan (zonder ingang als hij nog uit stond); geeft zijn samplerate. */
export async function ensureEngine(): Promise<number> {
  const info = await engine.ensure({ useInput: false });
  return info.sampleRate;
}

async function takeBytes(id: string): Promise<ArrayBuffer | null> {
  const local = await getTake(id);
  if (local) return local.arrayBuffer();
  const res = await fetch(`/api/takes/${id}`);
  return res.ok ? res.arrayBuffer() : null;
}

const loading = new Map<string, Promise<void>>();

/**
 * Zorgt dat de motor het geluid van deze takes heeft. Pakt alleen uit wat hij
 * nog niet heeft; een take die niet op deze computer staat wordt overgeslagen.
 */
export async function syncTakes(ids: string[], sampleRate: number): Promise<void> {
  const missing = await engine.missingSamples([...new Set(ids)]);
  await Promise.all(
    missing.map((id) => {
      let p = loading.get(id);
      if (!p) {
        p = (async () => {
          const bytes = await takeBytes(id);
          if (!bytes) return;
          // Uitpakken op de samplerate van de motor: de browser rekent het om.
          const buf = await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes);
          const ch = Math.min(2, buf.numberOfChannels);
          const pcm = new Float32Array(buf.length * ch);
          for (let c = 0; c < ch; c++) pcm.set(buf.getChannelData(c), c * buf.length);
          await engine.loadSample(id, ch, new Uint8Array(pcm.buffer));
        })().finally(() => loading.delete(id));
        loading.set(id, p);
      }
      return p.catch(() => {});
    }),
  );
}
