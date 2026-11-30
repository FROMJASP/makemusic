"use client";

// Afspelen via de geluidsmotor van de desktop-app (engine/, Rust) in plaats
// van via de browser. Stap 1: audiosporen met hun regions, het mengpaneel
// (fader, pan, dempen, solo, master) en de klik. Drums, de akkoordbegeleiding
// en de effecten in de inserts zitten nog niet in de motor.
//
// Het geluid van een take wordt hier uitgepakt op de samplerate van de motor
// en één keer doorgegeven; daarna heeft de motor het in zijn geheugen.

import { useCallback, useSyncExternalStore } from "react";
import { engine, hasEngine, type EngineStatus, type RunningInfo } from "@/lib/engine";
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

/**
 * Het scherm komt altijd nieuw van de server, de motor zit in de app. Een
 * oudere app kent de commando's van de eigen motor niet; dan zeggen we dat hij
 * bijgewerkt moet worden in plaats van een fout te geven.
 */
export const NATIVE_MIN_VERSION = "0.5.0";
let appVersion: string | null | undefined; // undefined = nog niet gevraagd, null = onbekend

function newer(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return true;
}

function askVersion() {
  if (appVersion !== undefined || !hasEngine()) return;
  appVersion = null;
  void import("@tauri-apps/api/app")
    .then((m) => m.getVersion())
    .then((v) => {
      appVersion = v;
      listeners.forEach((fn) => fn());
    })
    .catch(() => {});
}

/** "ok", "update" (app te oud of te oud om het te zeggen), of "none" (geen app). */
function support(): "ok" | "update" | "none" {
  if (!hasEngine()) return "none";
  askVersion();
  return appVersion && newer(appVersion, NATIVE_MIN_VERSION) ? "ok" : "update";
}

/**
 * Of de studio via de motor afspeelt. Alleen in een desktop-app die nieuw
 * genoeg is; in de browser altijd nee. Geeft [aan, beschikbaar, zetten, stand].
 */
export function useNativePlayback(): [boolean, boolean, (on: boolean) => void, "ok" | "update" | "none"] {
  const on = useSyncExternalStore(subscribe, snapshot, () => false);
  const state = useSyncExternalStore(subscribe, support, () => "none" as const);
  const available = state === "ok";
  const set = useCallback((v: boolean) => {
    wanted = v;
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {
      // geldt dan alleen nu
    }
    listeners.forEach((fn) => fn());
  }, []);
  return [on && available, available, set, state];
}

/**
 * De motor aan. Zonder `input` blijft hij zoals hij is (of start zonder ingang);
 * met `input` start hij zo nodig opnieuw met de standaardingang erbij.
 */
export function ensureEngine(input = false): Promise<RunningInfo> {
  return engine.ensure({ useInput: input });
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

// ---------------------------------------------------------------- status en meters

/**
 * Eén lezer van de motorstatus voor het hele scherm. De motor zet zijn
 * meterpieken bij elke vraag terug, dus twee lezers zouden elkaars pieken
 * opeten. Loopt zolang iemand meeleest.
 */
let latest: EngineStatus | null = null;
const held: number[] = [];
let readers = 0;
let raf = 0;
let busy = false;
const statusListeners = new Set<(s: EngineStatus) => void>();

function poll() {
  raf = requestAnimationFrame(poll);
  if (busy) return;
  busy = true;
  void engine
    .status()
    .then((st) => {
      latest = st;
      st.peaks.forEach((p, i) => (held[i] = p));
      statusListeners.forEach((fn) => fn(st));
    })
    .catch(() => {})
    .finally(() => (busy = false));
}

/** Meelezen met de motorstatus; geeft een functie om te stoppen. */
export function watchEngine(fn?: (s: EngineStatus) => void): () => void {
  if (fn) statusListeners.add(fn);
  if (readers++ === 0) raf = requestAnimationFrame(poll);
  return () => {
    if (fn) statusListeners.delete(fn);
    if (--readers === 0) {
      cancelAnimationFrame(raf);
      latest = null;
    }
  };
}

export const engineStatus = () => latest;

/**
 * Een meterbron voor een ingangskanaal van de motor, in de vorm van een
 * AnalyserNode zodat de gewone meter hem kan lezen: hij geeft de laatste piek.
 */
export function enginePeakSource(channel: number, right?: number): AnalyserNode {
  return {
    fftSize: 32,
    getFloatTimeDomainData(buf: Float32Array) {
      buf.fill(Math.max(held[channel] ?? 0, right === undefined ? 0 : (held[right] ?? 0)));
    },
  } as unknown as AnalyserNode;
}
