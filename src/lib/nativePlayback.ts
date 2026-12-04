"use client";

// Afspelen via de geluidsmotor van de desktop-app (engine/, Rust) in plaats
// van via de browser. Stap 1: audiosporen met hun regions, het mengpaneel
// (fader, pan, dempen, solo, master) en de klik. Drums, de akkoordbegeleiding
// en de effecten in de inserts zitten nog niet in de motor.
//
// Het geluid van een take wordt hier uitgepakt op de samplerate van de motor
// en één keer doorgegeven; daarna heeft de motor het in zijn geheugen.

import { readStatus } from "./statusBin";
import { useCallback, useSyncExternalStore } from "react";
import { engine, hasEngine, type ArrangementSpec, type EngineStatus, type LoudnessReading, type RunningInfo } from "@/lib/engine";
import { audioLocation, getTake } from "@/lib/takeStore";
import type { Take } from "@/db/schema";
import { tracksOf, type SongData } from "@/lib/song";
import { renderStem } from "@/lib/bounce";
import { stemIsStereo, stemKey, stemMembers, stemsNeeded, trimStem, type Stem } from "@/lib/nativeSpec";
import { api } from "@/lib/api";

const KEY = "ohmydaw-native-playback";
const listeners = new Set<() => void>();
// In de app staat de eigen motor standaard aan; uitzetten kan onder de rechtermuisknop op Play.
const read = () => {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
};
let wanted: boolean | null = null;
const snapshot = () => (wanted ??= read());

/**
 * Welke kaart, samplerate en buffer de motor gebruikt. Per computer bewaard;
 * leeg betekent: de standaard van het systeem.
 */
export interface EngineChoice {
  host: string | null;
  inputDevice: string | null;
  outputDevice: string | null;
  sampleRate: number | null;
  bufferFrames: number | null;
  /** Low Latency Mode: de kleinste buffer die de kaart aankan, meeluisteren zo strak mogelijk. */
  lowLatency?: boolean;
}
const CHOICE = "ohmydaw-engine-config";
const EMPTY: EngineChoice = { host: null, inputDevice: null, outputDevice: null, sampleRate: null, bufferFrames: null, lowLatency: false };
/** Wat de motor van een keuze krijgt. */
export const engineConfigOf = (c: EngineChoice) => ({
  inputDevice: c.inputDevice,
  outputDevice: c.outputDevice,
  sampleRate: c.sampleRate,
  bufferFrames: c.bufferFrames,
  lowLatency: !!c.lowLatency,
});
export function engineChoice(): EngineChoice {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(CHOICE) ?? "{}") };
  } catch {
    return EMPTY;
  }
}
export function saveEngineChoice(c: EngineChoice) {
  try {
    localStorage.setItem(CHOICE, JSON.stringify(c));
  } catch {
    // geldt dan alleen nu
  }
  lowLatencyNow = !!c.lowLatency;
  listeners.forEach((fn) => fn());
}

// ---------------------------------------------------------------- Low Latency Mode

let lowLatencyNow: boolean | null = null;
/** De motor is opnieuw gestart (andere kaart, buffer of Low Latency Mode): meeluisteren en ingangen opnieuw doorgeven. */
let epoch = 0;
/** Wat de motor bij de laatste start zei, voor de rondgang en de melding "geen kleinere buffer". */
let running: RunningInfo | null = null;
/** Een herstart die moest wachten tot het afspelen of opnemen stopte. */
let restartPending = false;
const note = (info: RunningInfo) => {
  running = info;
  return info;
};

/** De motor opnieuw starten met deze keuze; zonder ingang als die niet open wil. */
export async function restartEngine(c: EngineChoice = engineChoice()): Promise<RunningInfo> {
  restartPending = false;
  const config = engineConfigOf(c);
  try {
    return note(await engine.start({ ...config, useInput: true }));
  } catch (e) {
    note(await engine.start({ ...config, useInput: false }));
    throw e;
  } finally {
    epoch++;
    listeners.forEach((fn) => fn());
  }
}

/**
 * Low Latency Mode aan of uit, per computer bewaard. Draait de motor en speelt
 * hij niet, dan start hij meteen opnieuw met de kleinste buffer (of weer de
 * gewone); speelt of neemt hij op, dan bij de volgende start.
 */
export async function setLowLatency(on: boolean): Promise<RunningInfo | null> {
  saveEngineChoice({ ...engineChoice(), lowLatency: on });
  if (!hasEngine()) return null;
  if (!running) {
    // Dit scherm heeft de motor nog niet aangeraakt: bij de volgende start.
    restartPending = true;
    return null;
  }
  const st = await engine.status().catch(() => null);
  if (st?.playing || st?.recording) {
    restartPending = true;
    listeners.forEach((fn) => fn());
    return null;
  }
  return restartEngine().catch(() => running);
}

const llSnapshot = () => (lowLatencyNow ??= !!engineChoice().lowLatency);
const infoSnapshot = () => running;
const epochSnapshot = () => epoch;

/** [aan, zetten, wat de motor draait]. */
export function useLowLatency(): [boolean, (on: boolean) => void, RunningInfo | null] {
  const on = useSyncExternalStore(subscribe, llSnapshot, () => false);
  const info = useSyncExternalStore(subscribe, infoSnapshot, () => null);
  const set = useCallback((v: boolean) => void setLowLatency(v), []);
  return [on, set, info];
}

/** Wat de motor bij de laatste start zei (kanalen, samplerate), of null. */
export const useRunningInfo = () => useSyncExternalStore(subscribe, infoSnapshot, () => null);

/** Telt op bij elke herstart van de motor; zet hem in de afhankelijkheden van wat de motor moet weten. */
export const useEngineEpoch = () => useSyncExternalStore(subscribe, epochSnapshot, () => 0);

/**
 * De rondgang in milliseconden: wat de driver voor in- en uitgang opgeeft, of
 * zonder opgave twee keer de buffer.
 */
export function roundTripMs(st: Pick<EngineStatus, "inputLatencyMs" | "outputLatencyMs" | "bufferFrames"> | null, info: RunningInfo | null): number | null {
  if (st?.outputLatencyMs != null && st.inputLatencyMs != null) return st.outputLatencyMs + st.inputLatencyMs;
  const frames = st?.bufferFrames || info?.bufferFrames;
  if (!frames || !info) return null;
  return ((2 * frames) / info.sampleRate) * 1000;
}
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

/**
 * Vanaf deze versie rekent de motor de inserts (de ingebouwde effecten) zelf,
 * live per buffer; daarvoor kregen sporen met effecten een stem.
 */
export const FX_MIN_VERSION = "0.24.0";

/**
 * Voor headless tests met een nagebootste app (die een oud versienummer geeft
 * zodat een project zonder map opent): doen alsof de motor nieuw is. Alleen op
 * localhost en mini, nooit op ohmydaw.com.
 */
function devNewEngine(): boolean {
  try {
    return /^(localhost|127\.0\.0\.1|mini\.)/.test(location.hostname) && localStorage.getItem("ohmydaw-dev-engine") === "new";
  } catch {
    return false;
  }
}

/** Vanaf deze versie draaien plug-ins van anderen (CLAP) in de app. */
export const PLUGINS_MIN_VERSION = "0.25.0";

/** Vanaf deze versie exporteert de motor zelf (met plug-ins en compensatie). */
export const BOUNCE_MIN_VERSION = "0.28.0";

export function engineBounce(): boolean {
  askVersion();
  return devNewEngine() || (!!appVersion && newer(appVersion, BOUNCE_MIN_VERSION));
}

/** Vanaf deze versie rekent de motor freeze, bounce in place en bewerken (docs/offline.md). */
export const OFFLINE_MIN_VERSION = "0.56.0";

/** Of deze app freeze, bounce in place en bewerken kan. */
export function engineOffline(): boolean {
  askVersion();
  return devNewEngine() || (!!appVersion && newer(appVersion, OFFLINE_MIN_VERSION));
}

/** Vanaf deze versie meet de motor luidheid en kent hij de stemeffecten (engine/src/loudness.rs, fx/voice.rs). */
export const VOICE_MIN_VERSION = "0.57.0";

/** Of de motor van deze app luidheid meet. */
export function engineVoice(): boolean {
  askVersion();
  return devNewEngine() || (!!appVersion && newer(appVersion, VOICE_MIN_VERSION));
}

/**
 * Luidheid uit de motor: eerst de master, dan per gevraagd spoor (id). `reset` begint
 * een nieuwe meting. Null zonder (nieuwe genoeg) app.
 */
export async function engineLoudness(ids: string[], reset = false): Promise<LoudnessReading[] | null> {
  if (!hasEngine() || !engineVoice()) return null;
  const idx = ids.map((id) => trackOrder.indexOf(id));
  if (idx.some((i) => i < 0)) return null;
  try {
    return await engine.loudness(idx, reset);
  } catch {
    return null;
  }
}

/** Of deze app plug-ins van anderen kan laden. */
export function enginePlugins(): boolean {
  askVersion();
  return devNewEngine() || (!!appVersion && newer(appVersion, PLUGINS_MIN_VERSION));
}

/** Of de motor van deze app de inserts zelf rekent. */
export function engineFx(): boolean {
  askVersion();
  return devNewEngine() || (!!appVersion && newer(appVersion, FX_MIN_VERSION));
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
 * De samplerate van het open project (`SongData.sampleRate`). De motor draait
 * daarop als de kaart het kan; anders op wat Setup > Audio zegt.
 */
let projectRate: number | null = null;
/** Een samplerate die de kaart weigerde: niet bij elke play opnieuw proberen. */
let refusedRate: number | null = null;
export function setProjectRate(rate: number | null | undefined) {
  projectRate = rate ?? null;
}

/**
 * De motor aan. Zonder `input` blijft hij zoals hij is (of start zonder ingang);
 * met `input` start hij zo nodig opnieuw met de standaardingang erbij.
 */
export async function ensureEngine(input = false): Promise<RunningInfo> {
  const c = engineChoice();
  const config = engineConfigOf(c);
  let info: RunningInfo;
  if (restartPending) {
    // Low Latency Mode is omgezet tijdens het afspelen: nu pas opnieuw starten.
    try {
      info = await restartEngine(c);
    } catch (e) {
      if (input) throw e;
      info = note(await engine.ensure({ ...config, useInput: false }));
    }
  } else {
    try {
      // Met ingang als het kan, dan hoeft hij bij scherpstellen niet opnieuw te starten.
      info = note(await engine.ensure({ ...config, useInput: true }));
    } catch (e) {
      if (input) throw e;
      info = note(await engine.ensure({ ...config, useInput: false }));
    }
  }
  // Het project wil een andere samplerate: opnieuw starten. Takes en stems
  // worden daarna vanzelf op de nieuwe samplerate geladen (missingSamples, stemKey@rate).
  const want = projectRate;
  if (!want || info.sampleRate === want || refusedRate === want) return info;
  const useInput = info.inputChannels > 0;
  try {
    return note(await engine.start({ ...config, sampleRate: want, useInput }));
  } catch {
    refusedRate = want;
    return note(await engine.start({ ...config, useInput }));
  } finally {
    epoch++;
    listeners.forEach((fn) => fn());
  }
}

async function takeBytes(id: string): Promise<ArrayBuffer | null> {
  const local = await getTake(id);
  if (local) return local.arrayBuffer();
  const res = await api(`/api/takes/${id}`);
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
          // Uit een projectmap: de motor leest de wav zelf. Lukt dat niet (oudere app,
          // andere samplerate, geen wav), dan zoals hieronder via het scherm.
          const loc = audioLocation(id);
          if (loc && /\.wav$/i.test(loc.rel)) {
            try {
              return await engine.loadFile(id, loc.dir, loc.rel);
            } catch {
              // verder via het scherm
            }
          }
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

// ---------------------------------------------------------------- golfvormen

/**
 * De golfvorm van een stuk take uit de motor (docs/zware-sessies.md, stap 4): de
 * motor leest hem uit zijn peaktabel of van schijf, op precies de resolutie die het
 * scherm vraagt. Niets wordt in de browser uitgepakt. Null als het niet kan (in de
 * browser, de motor staat uit, een app van vóór 0.30.1): dan doet het scherm het zelf.
 */
export async function enginePeaks(id: string, fromSec: number, toSec: number, buckets: number): Promise<Float32Array[] | null> {
  if (!hasEngine() || !running || buckets < 1 || !(toSec > fromSec)) return null;
  const sr = running.sampleRate;
  const n = Math.min(20000, Math.max(1, Math.round(buckets)));
  const ask = async () => {
    const buf = await engine.takePeaks(id, Math.round(fromSec * sr), Math.round(toSec * sr), n);
    const all = new Float32Array(buf);
    const ch = Math.floor(all.length / n);
    if (!ch) throw new Error("leeg");
    return Array.from({ length: ch }, (_, c) => all.slice(c * n, (c + 1) * n));
  };
  try {
    return await ask();
  } catch {
    // De motor heeft de take nog niet: uit de projectmap laden kost niets (hij leest van schijf).
    const loc = audioLocation(id);
    if (!loc || !/\.wav$/i.test(loc.rel)) return null;
    try {
      await engine.loadFile(id, loc.dir, loc.rel);
      return await ask();
    } catch {
      return null;
    }
  }
}

// ---------------------------------------------------------------- status en meters

/**
 * Eén lezer van de motorstatus voor het hele scherm. De motor zet zijn
 * meterpieken bij elke vraag terug, dus twee lezers zouden elkaars pieken
 * opeten. Loopt zolang iemand meeleest.
 */
let latest: EngineStatus | null = null;
const held: number[] = [];
/** Meters van het afspelen: per spoor-id links en rechts, en de master. */
const trackHeld = new Map<string, [number, number]>();
let masterHeld: [number, number] = [0, 0];
/** De volgorde van de sporen in het arrangement dat de motor nu heeft. */
let trackOrder: string[] = [];

/** Het arrangement naar de motor, en onthouden welk spoor op welke plek staat (voor de meters). */
export function setEngineArrangement(spec: ArrangementSpec): Promise<void> {
  trackOrder = spec.tracks.map((t) => t.id);
  return engine.setArrangement(spec);
}
/** Een extra venster (winLink.ts) leest de status zelf; de volgorde krijgt het van het hoofdvenster. */
export function setTrackOrder(order: string[]) {
  trackOrder = order;
}
/** De volgorde van de sporen in de motor (voor extra vensters). */
export const trackOrderNow = () => trackOrder;
let readers = 0;
let raf = 0;
let busy = false;
const statusListeners = new Set<(s: EngineStatus) => void>();

function poll() {
  raf = requestAnimationFrame(poll);
  if (busy) return;
  busy = true;
  // Binair als de app dat kent (stap 9), anders JSON.
  void readStatus(engine.status)
    .then((st) => {
      latest = st;
      st.peaks.forEach((p, i) => (held[i] = p));
      trackHeld.clear();
      (st.trackPeaks ?? []).forEach((p, i) => trackOrder[i] && trackHeld.set(trackOrder[i], p));
      masterHeld = st.masterPeaks ?? [0, 0];
      statusListeners.forEach((fn) => fn(st));
    })
    .catch(() => {})
    .finally(() => (busy = false));
}

/**
 * De samplerate van een motor die al draait, zonder hem te herstarten (een
 * draaiende motor geeft bij `ensure` zonder ingang gewoon zijn gegevens terug).
 */
export async function runningSampleRate(): Promise<number> {
  return (await engine.ensure({ ...engineConfigOf(engineChoice()), useInput: false })).sampleRate;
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

// ---------------------------------------------------------------- stems

const stems = new Map<string, Promise<Stem | null>>();

/**
 * Een spoor dat de motor niet zelf uit regions kan spelen (drums, effecten,
 * de akkoordbegeleiding): offline uitrekenen met de code van de export en naar
 * de motor sturen. Eén keer per versie van dat spoor; daarna uit de kast.
 */
export function stemFor(song: SongData, takes: Take[], id: string, sampleRate: number, members: string[] = [], dry = false): Promise<Stem | null> {
  const key = `${stemKey(song, takes, id, members, dry)}@${sampleRate}`;
  let p = stems.get(key);
  if (!p) {
    p = (async () => {
      const buf = await renderStem(song, takes, id, sampleRate, 2, members, dry);
      const t = trimStem(buf.getChannelData(0), buf.getChannelData(1), sampleRate, key, stemIsStereo(song, id));
      if (!t) return null;
      const n = t.channels[0].length;
      const pcm = new Float32Array(n * t.channels.length);
      t.channels.forEach((c, i) => pcm.set(c, i * n));
      await engine.loadSample(key, t.channels.length, new Uint8Array(pcm.buffer));
      return t.stem;
    })().catch(() => null);
    stems.set(key, p);
  }
  return p;
}

/** Alle stems die een project nodig heeft, uitgerekend en bij de motor. */
export async function stemsFor(
  song: SongData,
  takes: Take[],
  sampleRate: number,
  skip?: ReadonlySet<string>,
  audible: (id: string) => boolean = () => true,
  fx = false,
): Promise<Record<string, Stem | null>> {
  const ids = stemsNeeded(song, skip, fx);
  // Bij een groep met effecten: welke leden erin meeklinken (demp en solo).
  const membersOf = (id: string) => (tracksOf(song).find((t) => t.id === id)?.kind === "group" ? stemMembers(song, id, audible, skip) : []);
  // De motor kan na een herstart zijn geheugen kwijt zijn: wat hij mist opnieuw.
  const known = ids.map((id) => `${stemKey(song, takes, id, membersOf(id), fx)}@${sampleRate}`);
  const missing = new Set(await engine.missingSamples(known));
  for (const k of known) if (missing.has(k) && stems.has(k)) stems.delete(k);
  const out: Record<string, Stem | null> = {};
  await Promise.all(ids.map(async (id) => (out[id] = await stemFor(song, takes, id, sampleRate, membersOf(id), fx))));
  return out;
}

const shim = (read: () => number) =>
  ({
    fftSize: 32,
    getFloatTimeDomainData(buf: Float32Array) {
      buf.fill(read());
    },
  }) as unknown as AnalyserNode;

/** Meterbronnen van een spoor tijdens het afspelen via de motor: twee voor stereo (L, R), anders één. */
export function engineTrackSources(id: string, stereo: boolean): AnalyserNode[] {
  const side = (i: 0 | 1) => () => trackHeld.get(id)?.[i] ?? 0;
  return stereo ? [shim(side(0)), shim(side(1))] : [shim(() => Math.max(...(trackHeld.get(id) ?? [0, 0])))];
}

/** De master van de motor, links en rechts. */
export function engineMasterSources(): AnalyserNode[] {
  return [shim(() => masterHeld[0]), shim(() => masterHeld[1])];
}
