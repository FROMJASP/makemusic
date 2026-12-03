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
/** Hoe ver het zoeken is, voor de kiezer (null: onbekend, bijvoorbeeld een oude app). */
let progress: { done: number; total: number; current: string } | null = null;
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
        progress = null;
        clearInterval(poll);
        emit();
      });
    // Elke halve seconde de voortgang ophalen zolang het loopt.
    const poll = setInterval(() => {
      void engine
        .pluginsScanProgress()
        .then((p) => {
          progress = p;
          emit();
        })
        .catch(() => clearInterval(poll));
    }, 500);
    emit();
  }
  return scanning;
}

export const isScanning = () => !!scanning;
export const scanProgress = () => progress;
/** Het zoeken stoppen; wat al gevonden is, komt in de lijst. */
export const stopScan = () => void engine.pluginsScanCancel().catch(() => {});

/** Het formaat dat we kiezen als een plug-in er in meer staat: CLAP, dan VST3, dan AU. */
export const FORMAT_ORDER = ["clap", "vst3", "au"];

/** Eén regel per plug-in (maker en naam), met de formaten waarin hij er is. */
export function groupPlugins(list: PluginInfo[]): { vendor: string; name: string; versions: PluginInfo[] }[] {
  const by = new Map<string, { vendor: string; name: string; versions: PluginInfo[] }>();
  for (const p of list) {
    const k = `${p.vendor}\u0000${p.name}`.toLowerCase();
    const g = by.get(k) ?? { vendor: p.vendor, name: p.name, versions: [] };
    g.versions.push(p);
    by.set(k, g);
  }
  const out = [...by.values()];
  for (const g of out) g.versions.sort((a, b) => FORMAT_ORDER.indexOf(a.format) - FORMAT_ORDER.indexOf(b.format));
  return out.sort((a, b) => (a.vendor || "~").localeCompare(b.vendor || "~") || a.name.localeCompare(b.name));
}

/** Een effect (iets met geluid erin), geen instrument. */
export const isEffectPlugin = (p: PluginInfo) => p.features.includes("audio-effect") || !p.features.includes("instrument");

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export function usePluginLibrary(): { lib: PluginLibrary | null; scanning: boolean; progress: { done: number; total: number; current: string } | null } {
  const l = useSyncExternalStore(subscribe, pluginLibrary, () => null);
  const s = useSyncExternalStore(subscribe, isScanning, () => false);
  const pr = useSyncExternalStore(subscribe, scanProgress, () => null);
  return { lib: l, scanning: s, progress: pr };
}
