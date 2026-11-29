"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Wat je geluidskaart betreft onthouden we per browser. Een interface als een
 * FM9 heeft meerdere in- en uitgangen, dus naast het apparaat kies je ook een
 * kanaal; anders neem je altijd de eerste op.
 */
export interface AudioSettings {
  inputDeviceId: string;
  inputChannel: number;
  outputDeviceId: string;
  /**
   * De gemeten rondgang in milliseconden: hoeveel later je spel binnenkomt dan
   * de klik waarop je speelde. Null betekent: nog niet gemeten, dan schatten we.
   */
  latencyMs: number | null;
}

const KEY = "makemusic.audio";
const DEFAULTS: AudioSettings = {
  inputDeviceId: "",
  inputChannel: 0,
  outputDeviceId: "",
  latencyMs: null,
};

function read(): AudioSettings {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

/** Zodat twee schermen tegelijk dezelfde keuze zien. */
const listeners = new Set<() => void>();
/** De laatst gelezen keuze; dezelfde waarde zolang er niets verandert. */
let current: AudioSettings | null = null;
const snapshot = () => (current ??= read());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function useAudioSettings(): [AudioSettings, (patch: Partial<AudioSettings>) => void] {
  const settings = useSyncExternalStore(subscribe, snapshot, () => DEFAULTS);

  const update = useCallback((patch: Partial<AudioSettings>) => {
    const next = { ...snapshot(), ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // privémodus; dan geldt de keuze alleen deze sessie
    }
    current = next;
    listeners.forEach((fn) => fn());
  }, []);

  return [settings, update];
}
