// Automation: per spoor (en de master) lijnen met punten voor volume, pan en
// de parameters van de ingebouwde effecten.
//
// - Punten staan in maten, net als regions: verandert het tempo, dan blijft een
//   fade op zijn tel staan.
// - Tussen twee punten een rechte lijn in de eenheid van de parameter. Volume
//   rekent in dB (een rechte lijn in dB is een exponentiële lijn in versterking,
//   zoals exponentialRampToValueAtTime), de rest lineair.
// - Voor het eerste punt geldt het eerste punt, na het laatste het laatste.
// - Een lijn zonder punten doet niets: dan geldt de fader of de knop.
//
// Dezelfde rekenregels in de mixer (live), de export, de stems voor de motor en
// in de motor zelf (engine/src/arrange.rs, `Curve`), zodat het overal gelijk klinkt.

import { EFFECTS, type Built, type Effect, type Target } from "./effects";
import { dbToFader, faderToDb, FADER_MAX_DB } from "./mixer";

export interface AutoPoint {
  /** Waar, in maten vanaf het begin van het stuk. */
  at: number;
  /** De waarde in de eenheid van de parameter (dB, -1..1, Hz, ...). */
  v: number;
}

/** Per parameter de punten: `volume`, `pan`, of `fx:<effect-id>:<parameter>`. */
export type Automation = Record<string, AutoPoint[]>;

export const VOLUME = "volume";
export const PAN = "pan";
/** Zo zacht kan automation; daaronder is het stil genoeg (onder de ruis van 16 bit). */
export const AUTO_MIN_DB = -100;

export const fxKey = (effectId: string, param: string) => `fx:${effectId}:${param}`;
export function parseFx(key: string): { id: string; param: string } | null {
  const m = /^fx:([^:]+):(.+)$/.exec(key);
  return m ? { id: m[1], param: m[2] } : null;
}

/** Of een lijn meedoet: alleen met minstens één punt. */
export const isActive = (points: AutoPoint[] | undefined): points is AutoPoint[] => !!points && points.length > 0;

/** De punten op volgorde (gelijke plekken houden hun volgorde: een sprong). */
export const sorted = (points: AutoPoint[]) => points.map((p, i) => [p, i] as const).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(([p]) => p);

/** De waarde op maat `bar`: rechte lijnen tussen de punten (punten op volgorde). */
export function valueAt(points: AutoPoint[], bar: number): number {
  const n = points.length;
  if (!n) return 0;
  if (bar <= points[0].at) return points[0].v;
  if (bar >= points[n - 1].at) return points[n - 1].v;
  // De laatste i met points[i].at <= bar.
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].at <= bar) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  return b.at > a.at ? a.v + ((b.v - a.v) * (bar - a.at)) / (b.at - a.at) : b.v;
}

/** Volume-automation in dB naar versterking. Geen harde nul: -100 dB is al niets. */
export const autoGain = (db: number) => Math.pow(10, Math.max(AUTO_MIN_DB, Math.min(FADER_MAX_DB, db)) / 20);

/** Een parameter zoals de lijn hem toont en bewaart. */
export interface AutoParam {
  key: string;
  min: number;
  max: number;
  def: number;
  unit: string;
  /** Hoe de baan hem tekent: van 0 (onder) tot 1 (boven). */
  toY(v: number): number;
  fromY(y: number): number;
  /** Afronding bij zetten en slepen. */
  step: number;
}

const linear = (key: string, min: number, max: number, def: number, unit: string, step: number): AutoParam => ({
  key, min, max, def, unit, step,
  toY: (v) => (v - min) / (max - min),
  fromY: (y) => min + Math.max(0, Math.min(1, y)) * (max - min),
});

/** Welke parameters een spoor (of de master, zonder pan) kan automatiseren. */
export function paramsOf(inserts: Effect[], withPan: boolean, sends: { id: string }[] = []): AutoParam[] {
  const out: AutoParam[] = [
    {
      key: VOLUME, min: AUTO_MIN_DB, max: FADER_MAX_DB, def: 0, unit: "dB", step: 0.1,
      // Op de schaal van de fader: rond nul fijn, onderin grof.
      toY: (v) => dbToFader(v),
      fromY: (y) => Math.max(AUTO_MIN_DB, faderToDb(Math.max(0, Math.min(1, y)))),
    },
  ];
  if (withPan) out.push(linear(PAN, -1, 1, 0, "", 0.01));
  // Het niveau van elke send: op de schaal van de fader, net als het volume.
  for (const snd of sends) out.push({ ...out[0], key: `send:${snd.id}` });
  for (const e of inserts) {
    for (const p of EFFECTS[e.type]) {
      if (p.auto === false) continue;
      out.push(linear(fxKey(e.id, p.key), p.min, p.max, e.params[p.key] ?? p.def, p.unit, p.step));
    }
  }
  return out;
}

export type { Target };

/** Een stuk van de tijdbalk in een geluidscontext: maat `originBar` klinkt op `startAt`. */
export interface AutoWindow {
  startAt: number;
  originBar: number;
  barDur: number;
  from: number;
  to: number;
}

/**
 * De punten van een lijn inplannen op hun AudioParams, van maat `from` tot `to`.
 * Begint met de waarde op `from`, dan een rechte lijn naar elk punt, en tot slot
 * naar de waarde op `to` (zodat een volgende ronde van een lus daar aansluit).
 */
export function scheduleLane(targets: Target[], points: AutoPoint[], w: AutoWindow, cancel = true) {
  const pts = sorted(points);
  const T = (bar: number) => w.startAt + (bar - w.originBar) * w.barDur;
  for (const t of targets) {
    if (cancel) t.param.cancelScheduledValues(0);
    t.param.setValueAtTime(t.map(valueAt(pts, w.from)), Math.max(0, T(w.from)));
    for (const p of pts) {
      if (p.at <= w.from || p.at >= w.to) continue;
      if (t.exp) t.param.exponentialRampToValueAtTime(t.map(p.v), T(p.at));
      else t.param.linearRampToValueAtTime(t.map(p.v), T(p.at));
    }
    const end = t.map(valueAt(pts, w.to));
    if (t.exp) t.param.exponentialRampToValueAtTime(end, T(w.to));
    else t.param.linearRampToValueAtTime(end, T(w.to));
  }
}

/** De waarde op één plek vastzetten (stilstaan): kort glijden tegen tikken. */
export function holdLane(targets: Target[], points: AutoPoint[], bar: number, now: number) {
  const v = valueAt(sorted(points), bar);
  for (const t of targets) {
    t.param.cancelScheduledValues(0);
    t.param.setTargetAtTime(t.map(v), now, 0.015);
  }
}

/** Waar de lijnen van één kanaal op terechtkomen. */
export interface ChannelNodes {
  /** Een eigen versterker voor de volumelijn (na de fader), of null. */
  gain: AudioParam | null;
  pan: AudioParam | null;
  built: Map<string, Built>;
  /** Per send zijn niveau (de GainNode van de send). */
  sends?: Map<string, AudioParam>;
}

const clampPan = (v: number) => Math.max(-1, Math.min(1, v));

/** De AudioParams achter één lijn van een kanaal. */
export function targetsOf(nodes: ChannelNodes, key: string): Target[] {
  if (key === VOLUME) return nodes.gain ? [{ param: nodes.gain, map: autoGain, exp: true }] : [];
  if (key === PAN) return nodes.pan ? [{ param: nodes.pan, map: clampPan }] : [];
  if (key.startsWith("send:")) {
    const param = nodes.sends?.get(key.slice(5));
    return param ? [{ param, map: autoGain, exp: true }] : [];
  }
  const fx = parseFx(key);
  if (!fx) return [];
  return nodes.built.get(fx.id)?.targets(fx.param) ?? [];
}

/** Alle lijnen van een kanaal inplannen (export, stems). */
export function automateChannel(nodes: ChannelNodes, lanes: Automation | undefined, w: AutoWindow) {
  for (const [key, points] of Object.entries(lanes ?? {})) {
    if (isActive(points)) scheduleLane(targetsOf(nodes, key), points, w);
  }
}

/** Welke effectparameters van een effect door een lijn bestuurd worden (die zet `update` niet). */
export function automatedParams(lanes: Automation | undefined, effectId: string): Set<string> {
  const out = new Set<string>();
  for (const [key, points] of Object.entries(lanes ?? {})) {
    const fx = parseFx(key);
    if (fx && fx.id === effectId && isActive(points)) out.add(fx.param);
  }
  return out;
}

/** Alleen de lijnen die het geluid van de effecten bepalen (voor de vingerafdruk van een stem). */
export function fxLanes(lanes: Automation | undefined): Automation {
  return Object.fromEntries(Object.entries(lanes ?? {}).filter(([k, p]) => k.startsWith("fx:") && isActive(p)));
}

/** Voor de motor: de punten in seconden, op volgorde. */
export const inSeconds = (points: AutoPoint[] | undefined, barDur: number): [number, number][] | undefined =>
  isActive(points) ? sorted(points).map((p) => [p.at * barDur, p.v]) : undefined;
