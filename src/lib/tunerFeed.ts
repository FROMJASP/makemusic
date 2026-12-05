// Het stemapparaat als dienst (5-12-2026): één lus voor het blok in de gereedschapsbalk en het zwevende venster. Luistert
// via de motor (engine_input_tap) naar de ingang van het gekozen spoor of een vaste ingang, rekent alleen als er geluid
// is (detectTone kijkt eerst naar het niveau) en geeft elke kijker de meting; die tekent zelf, buiten React om.

import { detectTone, ToneTracker, type Reading } from "./tuner";
import { engine, hasEngine } from "./engine";

export type TunerView = "needle" | "strobe";

export interface TunerSettings {
  /** "track": de ingang van het gekozen spoor (anders het eerste scherpe), of een vaste ingang (vanaf 0). */
  source: "track" | number;
  /** A4 in Hz. */
  ref: number;
  flats: boolean;
  view: TunerView;
}

export const REFS = [432, 435, 438, 440, 441, 442, 443, 444, 446];
const STORE = "ohmydaw-tuner";
const DEFAULTS: TunerSettings = { source: "track", ref: 440, flats: false, view: "needle" };

function load(): TunerSettings {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (v && typeof v === "object") {
      return {
        source: v.source === "track" || (Number.isInteger(v.source) && v.source >= 0) ? v.source : "track",
        ref: typeof v.ref === "number" && v.ref >= 400 && v.ref <= 480 ? v.ref : 440,
        flats: !!v.flats,
        view: v.view === "strobe" ? "strobe" : "needle",
      };
    }
  } catch {
    // Geen opslag of kapot: de standaard.
  }
  return { ...DEFAULTS };
}

let settings: TunerSettings | null = null;
const settingsSubs = new Set<(s: TunerSettings) => void>();

export function tunerSettings(): TunerSettings {
  return (settings ??= typeof window === "undefined" ? { ...DEFAULTS } : load());
}

export function setTunerSettings(patch: Partial<TunerSettings>) {
  settings = { ...tunerSettings(), ...patch };
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch {
    // Geen opslag: dan geldt het voor nu.
  }
  tracker.setRef(settings.ref);
  for (const f of settingsSubs) f(settings);
  restartTap();
}

export function onTunerSettings(f: (s: TunerSettings) => void): () => void {
  settingsSubs.add(f);
  return () => void settingsSubs.delete(f);
}

// ---------------------------------------------------------------- de lus

const WINDOW = 8192;
const EVERY_MS = 50;
const tracker = new ToneTracker(440);
const subs = new Set<(r: Reading | null) => void>();
let trackChannel: number | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let tapped: number | null = null;
let last: Reading | null = null;
let started = false;

let inputs = 2;
/** Hoeveel ingangen de kaart heeft (voor de keuze van de bron). */
export function setTunerInputs(n: number) {
  inputs = Math.max(2, n);
}
export function tunerInputs(): number {
  return inputs;
}

/** EditWindow zegt welke ingang het gekozen (of scherpe) spoor heeft. */
export function setTunerTrackChannel(ch: number | null) {
  if (ch === trackChannel) return;
  trackChannel = ch;
  restartTap();
}

function channelNow(): number {
  const s = tunerSettings();
  return s.source === "track" ? (trackChannel ?? 0) : s.source;
}

function restartTap() {
  if (tapped !== null && tapped !== channelNow()) {
    tapped = null;
    tracker.reset();
  }
}

function publish(r: Reading | null) {
  if (r === null && last === null) return;
  last = r;
  for (const f of subs) f(r);
}

async function tick() {
  timer = null;
  if (!subs.size) return;
  let wait = EVERY_MS;
  try {
    const ch = channelNow();
    const raw = await engine.inputTap(ch, WINDOW);
    tapped = ch;
    const rate = raw.byteLength >= 4 ? new DataView(raw).getUint32(0, true) : 0;
    const data = new Float32Array(raw.slice(4));
    if (!rate || data.length < WINDOW / 2) {
      publish(tracker.feed(null, performance.now()));
      wait = 500;
    } else {
      tracker.setRef(tunerSettings().ref);
      publish(tracker.feed(detectTone(data, rate), performance.now()));
    }
  } catch {
    // Geen motor (nog niet gestart, of een app van voor 0.109.0): later opnieuw.
    publish(null);
    wait = 1000;
  }
  if (subs.size && !timer) timer = setTimeout(() => void tick(), wait);
}

/** Een kijker erbij; de lus loopt zolang er een is. Alleen in de app (de motor). */
export function watchTuner(f: (r: Reading | null) => void): () => void {
  subs.add(f);
  f(last);
  if (hasEngine()) {
    if (!started) {
      started = true;
      // De motor met ingang aan (zoals scherpstellen); hij draait meestal al.
      void import("./nativePlayback").then((m) => m.ensureEngine(true)).catch(() => {});
    }
    if (!timer) timer = setTimeout(() => void tick(), 0);
  }
  return () => {
    subs.delete(f);
    if (subs.size) return;
    if (timer) clearTimeout(timer);
    timer = null;
    if (tapped !== null) void engine.inputTap(-1, 0).catch(() => {});
    tapped = null;
    last = null;
    tracker.reset();
  };
}
