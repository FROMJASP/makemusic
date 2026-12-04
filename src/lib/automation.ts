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

import type { TimeMap } from "./tempoMap";
import { EFFECTS, type Built, type Effect, type Target } from "./effects";
import { dbToFader, faderToDb, FADER_MAX_DB } from "./mixer";
import { isPluginParam, pluginParamsOf, pluginStep } from "./pluginParams";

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
/** Het "effect" van een instrument-plug-in in de lijnen van zijn spoor: `fx:inst:<parameter-id>` (app 0.191.0). In de
 * motor en de cache van pluginParams.ts heet die plug-in `inst:<spoor>`. */
export const INST_FX = "inst";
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

/**
 * Welke parameters een spoor (of de master, zonder pan) kan automatiseren. Een plug-in van anderen: de parameters die zijn
 * host meldde (pluginParams.ts), 0..1; plus de lijnen in `lanes` van een plug-in die (nog) niets meldde.
 */
export function paramsOf(inserts: Effect[], withPan: boolean, sends: { id: string }[] = [], lanes?: Automation, instId?: string | null): AutoParam[] {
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
  // Een instrument-plug-in (`instId` = zijn naam in de motor, "inst:<spoor>"): zijn parameters vóór de inserts.
  if (instId) out.push(...pluginLanes(INST_FX, instId, lanes));
  for (const e of inserts) {
    if (e.type === "plugin") {
      out.push(...pluginLanes(e.id, e.id, lanes));
      continue;
    }
    for (const p of EFFECTS[e.type]) {
      if (p.auto === false) continue;
      out.push(linear(fxKey(e.id, p.key), p.min, p.max, e.params[p.key] ?? p.def, p.unit, p.step));
    }
  }
  return out;
}

/** De lijnen van een plug-in: wat de host meldde (cache onder `cacheId`), plus lijnen in `lanes` die hij (nog) niet meldde. */
function pluginLanes(fxId: string, cacheId: string, lanes: Automation | undefined): AutoParam[] {
  const out: AutoParam[] = [];
  const seen = new Set<string>();
  for (const p of pluginParamsOf(cacheId) ?? []) {
    seen.add(String(p.id));
    out.push(linear(fxKey(fxId, String(p.id)), 0, 1, p.value, "%", pluginStep(p.steps)));
  }
  for (const k of Object.keys(lanes ?? {})) {
    const fx = parseFx(k);
    if (fx && fx.id === fxId && isPluginParam(fx.param) && !seen.has(fx.param)) out.push(linear(k, 0, 1, 0.5, "%", 0.001));
  }
  return out;
}

export type { Target };

/** Een stuk van de tijdbalk in een geluidscontext: maat `originBar` klinkt op `startAt`. */
export interface AutoWindow {
  startAt: number;
  originBar: number;
  map: TimeMap;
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
  const T = (bar: number) => w.startAt + w.map.secBetween(w.originBar, bar);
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
export const inSeconds = (points: AutoPoint[] | undefined, map: TimeMap): [number, number][] | undefined =>
  isActive(points) ? sorted(points).map((p) => [map.sec(p.at), p.v]) : undefined;

// ---------------------------------------------------------------- opnemen

/**
 * Hoe een spoor met zijn automation omgaat, zoals in Pro Tools en Logic. Trim: een knop verzetten schrijft een verschil
 * bovenop de lijn die er is (zoals Touch: zolang je vasthoudt, dan terug); stilstaand schuift hij de hele lijn. Off: de
 * lijnen klinken niet en de knoppen volgen ze niet (ze blijven bewaard).
 */
export type AutoMode = "read" | "touch" | "latch" | "write" | "trim" | "off";
export const AUTO_MODES: AutoMode[] = ["off", "read", "touch", "latch", "write", "trim"];

/**
 * Trim: de lijn `base` plus het verschil `delta` (punten met een verschil, recht ertussen, buiten de punten het eerste
 * of laatste verschil), van `from` tot `to`. Punten op elke plek waar een van beide knikt, begrensd op `min` tot `max`.
 */
export function trimPoints(base: AutoPoint[], delta: AutoPoint[], from: number, to: number, min = -Infinity, max = Infinity): AutoPoint[] {
  const b = sorted(base);
  const d = sorted(delta);
  if (!d.length) return [];
  // Een open stuk (`to` oneindig) loopt tot het laatste verschil.
  const end = to === Infinity ? Math.max(from, d[d.length - 1].at) : to;
  const at = [...new Set([from, ...b.map((p) => p.at), ...d.map((p) => p.at), end].filter((x) => x >= from && x <= end))].sort((x, y) => x - y);
  return at.map((t) => ({ at: t, v: Math.max(min, Math.min(max, (b.length ? valueAt(b, t) : 0) + valueAt(d, t))) }));
}

/** Trim bij stilstand: de hele lijn `delta` hoger of lager, begrensd. */
export function shiftPoints(points: AutoPoint[], delta: number, min = -Infinity, max = Infinity): AutoPoint[] {
  return points.map((p) => ({ ...p, v: Math.max(min, Math.min(max, p.v + delta)) }));
}

/**
 * Een geschreven stuk lijn uitdunnen (Ramer-Douglas-Peucker op de hoogte in de
 * baan): een punt blijft alleen als de lijn zonder hem meer dan `tol` (van 0 tot 1
 * van de baan) zou afwijken. Begin en eind blijven altijd; een sprong (twee punten
 * op dezelfde plek) ook.
 */
export function thinPoints(points: AutoPoint[], toY: (v: number) => number, tol = 0.015): AutoPoint[] {
  const n = points.length;
  if (n <= 2) return points.slice();
  const ys = points.map((p) => toY(p.v));
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const pa = points[a];
    const pb = points[b];
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const p = points[i];
      // Een sprong houden we: de lijn ervoor en erna kan dan niet recht.
      const span = pb.at - pa.at;
      const lineY = span > 0 ? ys[a] + ((ys[b] - ys[a]) * (p.at - pa.at)) / span : ys[a];
      const d = p.at === pa.at || p.at === pb.at ? Infinity : Math.abs(ys[i] - lineY);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Een geschreven stuk: van `from` tot `to` (Infinity: loopt nog), de punten ertussen. */
export interface WriteSeg {
  from: number;
  to: number;
  points: AutoPoint[];
  /** Na het eind in zoveel maten terug naar de oude lijn (0: meteen). */
  glide: number;
}

/**
 * Een geschreven stuk in een lijn zetten. Voor `from` blijft de oude lijn, dan
 * het geschreven stuk, en na `to` glijdt hij terug naar de oude lijn. Zonder
 * oude punten is de oude lijn `fallback` (de fader of de knop).
 */
export function writeSegment(base: AutoPoint[], seg: WriteSeg, fallback: number): AutoPoint[] {
  const old = sorted(base);
  const was = (bar: number) => (old.length ? valueAt(old, bar) : fallback);
  const out = old.filter((p) => p.at < seg.from);
  const first = was(seg.from);
  out.push({ at: seg.from, v: first });
  const pts = seg.points.filter((p) => p.at >= seg.from && p.at <= seg.to);
  out.push(...pts);
  if (seg.to === Infinity) return out;
  const last = pts.length ? pts[pts.length - 1].v : first;
  out.push({ at: seg.to, v: last });
  const back = seg.to + Math.max(0, seg.glide);
  out.push({ at: back, v: was(back) });
  out.push(...old.filter((p) => p.at > back));
  return tidy(out);
}

/** Dubbele punten weg: gelijk aan de buren op dezelfde plek, of midden in een vlak stuk. */
export function tidy(points: AutoPoint[]): AutoPoint[] {
  const out: AutoPoint[] = [];
  for (const p of points) {
    const a = out[out.length - 1];
    const b = out[out.length - 2];
    if (a && a.at === p.at && a.v === p.v) continue;
    // Drie op een rij met dezelfde waarde: de middelste doet niets.
    if (a && b && a.v === p.v && b.v === p.v && b.at !== a.at && a.at !== p.at) out.pop();
    out.push(p);
  }
  return out;
}

/** Eén punt zetten (stilstaan en een knop verzetten): op dezelfde plek vervangt hij. */
export function placePoint(points: AutoPoint[], at: number, v: number): AutoPoint[] {
  const near = (p: AutoPoint) => Math.abs(p.at - at) < 1e-6;
  return [...sorted(points).filter((p) => !near(p)), { at, v }].sort((a, b) => a.at - b.at);
}
