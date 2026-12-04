// Knoppen die hun automationlijn volgen, en aanraken om te schrijven.
//
// Eén plek per venster weet de lijnen, de modus per spoor, of er gespeeld wordt
// en waar de playhead (of de cursor) staat. Een knop (fader, pan, send, effect)
// meldt zich hier met zijn id (`<spoor>|<parameter>`) en krijgt de waarde die
// hij moet tonen, buiten React om, net als de meters: alleen als die verandert.
//
// Aanraken: `touchStart`, `touchMove`, `touchEnd`. `touchMove` zegt of de beweging
// hier blijft (er is een lijn, of er wordt geschreven): dan zet de knop het project
// niet, maar toont hij zelf de waarde en schrijft de schrijver (`setTouchSink`).

import { useEffect, useLayoutEffect, useRef } from "react";
import { isActive, sorted, valueAt, type Automation, type AutoMode, type AutoPoint } from "./automation";

export const autoId = (owner: string, key: string) => `${owner}|${key}`;
export function splitId(id: string): [string, string] {
  const i = id.indexOf("|");
  return [id.slice(0, i), id.slice(i + 1)];
}

/** Wie aanrakingen verwerkt: de schrijver in het hoofdvenster, of de link naar daar. */
export interface TouchSink {
  start(id: string, v: number): void;
  move(id: string, v: number): void;
  end(id: string, v: number): void;
}

let lanes: Record<string, Automation | undefined | null> = {};
let modes: Record<string, AutoMode> = {};
let playing = false;
let bar = 0;
const cache = new Map<string, AutoPoint[] | null>();
/** Aangeraakte knoppen; met een waarde als de beweging hier bleef. */
const touched = new Map<string, number | null>();
const listeners = new Map<string, Set<(v: number | null) => void>>();
const shown = new Map<(v: number | null) => void, number | null>();
let sink: TouchSink | null = null;

export function setTouchSink(s: TouchSink | null) {
  sink = s;
}

function laneOf(id: string): AutoPoint[] | null {
  if (cache.has(id)) return cache.get(id)!;
  const [owner, key] = splitId(id);
  const pts = lanes[owner]?.[key];
  const out = isActive(pts) ? sorted(pts) : null;
  cache.set(id, out);
  return out;
}

// Modulatoren (modulators.ts): de lijnen met de modulatie erin, alleen om te tonen. Een knop beweegt dan mee, maar
// slepen zet gewoon zijn eigen stand (`consumes` kijkt alleen naar de echte lijnen).
let modLanes: Record<string, Automation | undefined> = {};
const modCache = new Map<string, AutoPoint[] | null>();
export function setModLanes(next: Record<string, Automation | undefined>) {
  if (next === modLanes) return;
  modLanes = next;
  modCache.clear();
  emitAll();
}
function modLaneOf(id: string): AutoPoint[] | null {
  if (modCache.has(id)) return modCache.get(id)!;
  const [owner, key] = splitId(id);
  const pts = modLanes[owner]?.[key];
  const out = isActive(pts) ? sorted(pts) : null;
  modCache.set(id, out);
  return out;
}

// VCA's (vca.ts): wat de VCA's boven een spoor bij zijn volume optellen (per spoor-id, een getal of een lijn). De fader
// van een lid toont zijn eigen stand plus dat (via `setModLanes`); slepen zet zijn eigen stand (`ownValue`).
let offsets: Record<string, readonly AutoPoint[] | number> = {};
export function setVcaOffsets(next: Record<string, readonly AutoPoint[] | number>) {
  offsets = next;
}
function offsetAt(id: string): number {
  const [owner, key] = splitId(id);
  const o = key === "volume" ? offsets[owner] : undefined;
  return o === undefined ? 0 : typeof o === "number" ? o : o.length ? valueAt(o as AutoPoint[], bar) : 0;
}
const FADER_LOW = -100;
const FADER_HIGH = 12;
/** Van wat een fader toont (met de VCA's erbij) naar zijn eigen stand. Zonder VCA dezelfde waarde. */
export function ownValue(id: string | undefined, shown: number): number {
  if (!id) return shown;
  const off = offsetAt(id);
  return off ? Math.max(FADER_LOW, Math.min(FADER_HIGH, shown - off)) : shown;
}

/** Wat een knop nu toont: zijn eigen beweging, de lijn (met modulatie), of niets (dan zijn eigen waarde). */
export function displayOf(id: string): number | null {
  const t = touched.get(id);
  if (t !== undefined && t !== null) {
    const off = offsetAt(id);
    return off ? Math.max(FADER_LOW, Math.min(FADER_HIGH, t + off)) : t;
  }
  const pts = modLaneOf(id) ?? laneOf(id);
  return pts ? valueAt(pts, bar) : null;
}

function emit(id: string) {
  const set = listeners.get(id);
  if (!set) return;
  const v = displayOf(id);
  for (const fn of set) {
    if (shown.get(fn) === v) continue;
    shown.set(fn, v);
    fn(v);
  }
}
const emitAll = () => {
  for (const id of listeners.keys()) emit(id);
};

/** De lijnen per spoor (en `__master`) en de modus van elk spoor dat automation kan. */
export function setAutoLanes(next: Record<string, Automation | undefined | null>, nextModes?: Record<string, AutoMode>) {
  lanes = next;
  if (nextModes) modes = nextModes;
  cache.clear();
  emitAll();
}
export function setAutoPlaying(on: boolean) {
  playing = on;
}
export const autoPlaying = () => playing;
/** Waar de playhead staat (of de cursor bij stilstand), in maten. */
export function setAutoBar(at: number) {
  if (at === bar) return;
  bar = at;
  emitAll();
}
export const autoBar = () => bar;
export const modeOf = (owner: string): AutoMode | undefined => modes[owner];

/** Blijft een beweging van deze knop hier (lijn of schrijven), of zet hij het project? */
export function consumes(id: string): boolean {
  const [owner] = splitId(id);
  const mode = modes[owner];
  if (!mode || mode === "off") return false;
  // Trim schrijft alleen bovenop een lijn die er is; zonder lijn zet de knop gewoon zijn stand.
  if (mode === "trim") return !!laneOf(id);
  return !!laneOf(id) || (playing && mode !== "read");
}

export function subscribe(id: string, fn: (v: number | null) => void): () => void {
  let set = listeners.get(id);
  if (!set) listeners.set(id, (set = new Set()));
  set.add(fn);
  const v = displayOf(id);
  shown.set(fn, v);
  fn(v);
  return () => {
    set.delete(fn);
    shown.delete(fn);
    if (!set.size) listeners.delete(id);
  };
}

/** MIDI learn: een knop aanraken kiest hem (MidiControl.tsx). True: de aanraking is daarmee op. */
let probe: ((id: string) => boolean) | null = null;
export const setTouchProbe = (p: ((id: string) => boolean) | null) => void (probe = p);
/** De probe van nu (om hem na een eigen keuze terug te zetten, zoals de modulatoren doen). */
export const touchProbe = () => probe;

/** Wie wil weten welke knop het laatst is aangeraakt (de automation-stand, autoFocus.ts). */
const touchedBy = new Set<(id: string) => void>();
export function onTouched(fn: (id: string) => void): () => void {
  touchedBy.add(fn);
  return () => void touchedBy.delete(fn);
}

export function touchStart(id: string, v: number) {
  if (probe?.(id)) return;
  for (const fn of touchedBy) fn(id);
  if (!modes[splitId(id)[0]]) return;
  touched.set(id, null);
  sink?.start(id, v);
}
/** Een beweging; true als hij hier blijft (de knop zet het project dan niet). */
export function touchMove(id: string, v: number): boolean {
  if (!consumes(id)) {
    if (touched.has(id)) touched.set(id, null);
    return false;
  }
  if (touched.has(id)) {
    touched.set(id, v);
    sink?.move(id, v);
    emit(id);
  }
  return true;
}
export function touchEnd(id: string) {
  if (!touched.has(id)) return;
  const v = touched.get(id) ?? displayOf(id);
  // Eerst de schrijver (die zet zijn voorlopige lijn), dan pas de knop terug op de lijn.
  if (v !== null) sink?.end(id, v);
  touched.delete(id);
  emit(id);
}

/**
 * Voor een knop: volg de lijn met `id` en teken buiten React om met `apply`.
 * `value` is de eigen waarde van de knop (zonder lijn). Geeft wat de knop nu toont
 * en de aanraak-functies terug.
 */
export function useAutoValue(id: string | undefined, value: number, apply: (v: number) => void) {
  const disp = useRef<number | null>(null);
  const val = useRef(value);
  const app = useRef(apply);
  useLayoutEffect(() => {
    val.current = value;
    app.current = apply;
    // React tekende de eigen waarde; volgt de knop een lijn, dan die er weer over.
    if (disp.current !== null && disp.current !== value) apply(disp.current);
  });
  useEffect(() => {
    if (!id) return;
    const off = subscribe(id, (v) => {
      disp.current = v;
      app.current(v ?? val.current);
    });
    return () => {
      off();
      if (disp.current !== null) app.current(val.current);
      disp.current = null;
    };
  }, [id]);
  return {
    shown: () => disp.current ?? val.current,
    start: () => void (id && touchStart(id, disp.current ?? val.current)),
    move: (v: number) => (id ? touchMove(id, v) : false),
    end: () => void (id && touchEnd(id)),
  };
}
