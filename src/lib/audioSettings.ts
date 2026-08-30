"use client";

import { useCallback, useEffect, useState } from "react";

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
const listeners = new Set<(s: AudioSettings) => void>();

export function useAudioSettings(): [AudioSettings, (patch: Partial<AudioSettings>) => void] {
  const [settings, setSettings] = useState<AudioSettings>(DEFAULTS);

  useEffect(() => {
    setSettings(read());
    const fn = (s: AudioSettings) => setSettings(s);
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);

  const update = useCallback((patch: Partial<AudioSettings>) => {
    const next = { ...read(), ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // privémodus; dan geldt de keuze alleen deze sessie
    }
    listeners.forEach((fn) => fn(next));
  }, []);

  return [settings, update];
}
