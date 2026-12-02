"use client";

// De plug-ins van anderen op deze computer (CLAP, later VST3 en AU). De app
// zoekt ze in een eigen proces (een plug-in die crasht bij het openen neemt de
// app niet mee) en onthoudt de lijst op deze computer, niet in het project:
// een ander kan andere plug-ins hebben.

import { useSyncExternalStore } from "react";
import { engine, type PluginInfo } from "@/lib/engine";

const KEY = "ohmydaw-plugins";

export interface PluginLibrary {
  plugins: PluginInfo[];
  /** Bestanden die niet open wilden (of crashten). */
  failed: string[];
  scannedAt: number;
}

let lib: PluginLibrary | null | undefined;
let scanning: Promise<PluginLibrary> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export function pluginLibrary(): PluginLibrary | null {
  if (lib === undefined) {
    try {
      lib = JSON.parse(localStorage.getItem(KEY) ?? "null") as PluginLibrary | null;
    } catch {
      lib = null;
    }
  }
  return lib ?? null;
}

/** Opnieuw zoeken. Eén tegelijk; wie het al aan het doen is krijgt dezelfde. */
export function scanPlugins(): Promise<PluginLibrary> {
  if (!scanning) {
    scanning = engine
      .pluginsScan()
      .then((r) => {
        lib = { plugins: r.plugins, failed: r.failed, scannedAt: Date.now() };
        try {
          localStorage.setItem(KEY, JSON.stringify(lib));
        } catch {
          // geldt dan alleen nu
        }
        return lib;
      })
      .finally(() => {
        scanning = null;
        emit();
      });
    emit();
  }
  return scanning;
}

export const isScanning = () => !!scanning;

/** Een effect (iets met geluid erin), geen instrument. */
export const isEffectPlugin = (p: PluginInfo) => p.features.includes("audio-effect") || !p.features.includes("instrument");

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export function usePluginLibrary(): { lib: PluginLibrary | null; scanning: boolean } {
  const l = useSyncExternalStore(subscribe, pluginLibrary, () => null);
  const s = useSyncExternalStore(subscribe, isScanning, () => false);
  return { lib: l, scanning: s };
}
