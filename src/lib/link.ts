/**
 * Ableton Link (docs/link.md): tempo, maat en start/stop delen met andere apps op het
 * netwerk. De sessie zit in de motor (engine/src/link.rs); hier één gedeelde poll van
 * de stand, de keuze per computer (`ohmydaw-link`) en de commando's.
 */
import { useSyncExternalStore } from "react";
import { hasEngine } from "@/lib/engine";

export interface LinkState {
  /** Link staat aan. */
  on: boolean;
  /** Start/stop delen met de anderen. */
  startStop: boolean;
  peers: number;
  /** Het tempo van de sessie (0: onbekend). */
  bpm: number;
  /** De sessie speelt (alleen met start/stop delen). */
  playing: boolean;
  /** De app kent Link (vanaf de versie met Link). */
  available: boolean;
}

interface RustStatus {
  enabled: boolean;
  startStop: boolean;
  peers: number;
  bpm: number;
  playing: boolean;
}

const KEY = "ohmydaw-link";
const OFF: LinkState = { on: false, startStop: false, peers: 0, bpm: 0, playing: false, available: false };
let state: LinkState = OFF;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let restored = false;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

function saved(): { on: boolean; startStop: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { on: !!v.on, startStop: v.startStop !== false };
  } catch {
    return { on: false, startStop: true };
  }
}

function put(st: RustStatus) {
  // Afgerond, zodat een tempo dat op de laatste decimaal schommelt niet elke poll alles opnieuw laat rekenen.
  const next: LinkState = { on: st.enabled, startStop: st.startStop, peers: st.peers, bpm: Math.round(st.bpm * 1000) / 1000, playing: st.playing, available: true };
  if (next.on === state.on && next.startStop === state.startStop && next.peers === state.peers && next.bpm === state.bpm && next.playing === state.playing && state.available) return;
  state = next;
  listeners.forEach((f) => f());
}

async function poll() {
  try {
    if (!restored) {
      restored = true;
      const s = saved();
      if (s.on) put(await invoke<RustStatus>("engine_link_set", { on: true, startStop: s.startStop }));
    }
    put(await invoke<RustStatus>("engine_link_status"));
  } catch {
    // Een app zonder Link: geen knop.
    if (timer) clearInterval(timer);
    timer = null;
  }
}

function subscribe(f: () => void) {
  listeners.add(f);
  if (!timer && hasEngine()) {
    void poll();
    // Vaak genoeg dat een tempo- of startwissel van een ander snel doorkomt.
    timer = setInterval(() => void poll(), 100);
  }
  return () => {
    listeners.delete(f);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** De stand van Link, bijgewerkt zolang iemand kijkt. */
export function useLink(): LinkState {
  return useSyncExternalStore(subscribe, () => state, () => OFF);
}

/** Link aan of uit, start/stop delen aan of uit (bewaard op deze computer). */
export async function setLink(on: boolean, startStop = state.startStop || !state.available): Promise<LinkState> {
  try {
    localStorage.setItem(KEY, JSON.stringify({ on, startStop }));
  } catch {}
  restored = true;
  put(await invoke<RustStatus>("engine_link_set", { on, startStop }));
  return state;
}

/** Een tempo uit OhMyDAW naar de sessie. */
export function linkTempo(bpm: number) {
  if (!state.on || !(bpm > 0)) return;
  void invoke("engine_link_tempo", { bpm }).catch(() => {});
}

/** Rust gebruikt snake_case in de tempokaart. */
type EngineMap = { sections: { startBar: number; bpm: number; num: number; den: number }[]; tempos?: { bar: number; bpm: number; ramp: boolean }[] };

/** Een ander tempo terwijl de motor speelt: dezelfde plek in kwartnoten, eind en lus in monsters van het nieuwe tempo. */
export function setTempoLive(map: EngineMap, end: number | null, loop: [number, number] | null): Promise<void> {
  const rust = { sections: map.sections.map((s) => ({ start_bar: s.startBar, bpm: s.bpm, num: s.num, den: s.den })), ...(map.tempos ? { tempos: map.tempos } : {}) };
  return invoke<void>("engine_set_tempo_live", { map: rust, end, looped: loop });
}
