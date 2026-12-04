// Fadevormen (stap 2 van docs/regions-ux.md). Een vorm is een functie van 0 (stil) naar 1 (vol);
// een fade in leest hem vooruit, een fade uit achteruit. Afspelen, export en motor (arrange.rs)
// leggen een gebogen fade als FADE_STEPS rechte stukjes door dezelfde punten, zodat ze gelijk klinken.
// Geen React, geen CSS: verify:theory laadt dit bestand.

/** `curve`: buiging -1 (snel omhoog, logaritmisch) tot 1 (traag, exponentieel), 0 is recht.
 *  `s`: S-curve, buiging 1 steil in het midden, -1 andersom. `eqp`: gelijk vermogen (sinus). */
export type FadeShape = { kind: "curve" | "s" | "eqp"; bend?: number };

/** In zoveel rechte stukjes klinkt een gebogen fade. Ook in arrange.rs (`FADE_STEPS`). */
export const FADE_STEPS = 32;
/** Hoe sterk een buiging van 1 is. Ook in arrange.rs. */
const K = 6;

export const FADE_PRESETS = {
  linear: { kind: "curve", bend: 0 },
  exp: { kind: "curve", bend: 0.6 },
  log: { kind: "curve", bend: -0.6 },
  s: { kind: "s", bend: 0.6 },
  eqp: { kind: "eqp" },
} as const satisfies Record<string, FadeShape>;
export type FadePreset = keyof typeof FADE_PRESETS;

const clampBend = (b: number) => Math.max(-1, Math.min(1, Math.round(b * 100) / 100));

function curve(k: number, x: number): number {
  return Math.abs(k) < 1e-9 ? x : (Math.exp(k * x) - 1) / (Math.exp(k) - 1);
}

/** Recht (of geen vorm): dan een stuk, zoals altijd. */
export function isLinear(s: FadeShape | undefined): boolean {
  return !s || (s.kind === "curve" && Math.abs(s.bend ?? 0) < 1e-9);
}

/** De vorm op `x` (0 tot 1). */
export function shapeGain(s: FadeShape | undefined, x: number): number {
  const v = Math.max(0, Math.min(1, x));
  if (!s) return v;
  if (s.kind === "eqp") return Math.sin((Math.PI / 2) * v);
  const k = K * (s.bend ?? 0);
  if (s.kind === "s") return v < 0.5 ? 0.5 * curve(k, 2 * v) : 1 - 0.5 * curve(k, 2 - 2 * v);
  return curve(k, v);
}

/** Welke voorinstelling dit is, of null als hij gebogen is. */
export function presetOf(s: FadeShape | undefined): FadePreset | null {
  if (isLinear(s)) return "linear";
  for (const [name, p] of Object.entries(FADE_PRESETS) as [FadePreset, FadeShape][]) {
    if (p.kind === s!.kind && Math.abs((p.bend ?? 0) - (s!.bend ?? 0)) < 1e-9) return name;
  }
  return null;
}

/** Buigen (wiel of slepen): een stap erbij; gelijk vermogen wordt dan een gewone curve. Recht wordt `undefined`. */
export function bendBy(s: FadeShape | undefined, d: number): FadeShape | undefined {
  const kind = !s || s.kind === "eqp" ? "curve" : s.kind;
  const from = !s ? 0 : s.kind === "eqp" ? -0.6 : (s.bend ?? 0);
  const bend = clampBend(from + d);
  return kind === "curve" && bend === 0 ? undefined : { kind, bend };
}

/** Een vorm om te bewaren: recht is geen vorm. */
export function cleanShape(s: FadeShape | undefined): FadeShape | undefined {
  if (isLinear(s)) return undefined;
  return s!.kind === "eqp" ? { kind: "eqp" } : { kind: s!.kind, bend: clampBend(s!.bend ?? 0) };
}

type Faded = { length: number; fadeIn: number; fadeOut: number; fadeInShape?: FadeShape; fadeOutShape?: FadeShape };

/** Het volume door de fades heen op `t` seconden in de region (0 tot 1). */
export function fadeEnv(r: Faded, t: number): number {
  let v = 1;
  if (r.fadeIn > 0 && t < r.fadeIn) v = Math.min(v, shapeGain(r.fadeInShape, t / r.fadeIn));
  if (r.fadeOut > 0 && t > r.length - r.fadeOut) v = Math.min(v, shapeGain(r.fadeOutShape, Math.max(0, (r.length - t) / r.fadeOut)));
  return v;
}

/** De knikpunten van de fades in seconden (ongesorteerd, mogelijk dubbel): het eind van elke fade, en
 *  bij een gebogen fade de FADE_STEPS - 1 punten ertussen. */
export function fadeKnots(r: Faded): number[] {
  const out: number[] = [];
  const nIn = isLinear(r.fadeInShape) ? 1 : FADE_STEPS;
  const nOut = isLinear(r.fadeOutShape) ? 1 : FADE_STEPS;
  for (let i = 1; i <= nIn; i++) out.push((r.fadeIn * i) / nIn);
  for (let j = 1; j <= nOut; j++) out.push(r.length - (r.fadeOut * j) / nOut);
  return out;
}

/** Crossfade: gelijk vermogen (sinus en cosinus, geen dip bij ongelijk geluid) of gelijke versterking (recht). */
export type XfadeKind = "power" | "gain";
export const xfadeShape = (k: XfadeKind): FadeShape | undefined => (k === "power" ? { kind: "eqp" } : undefined);

/** De lijn van een fade om te tekenen: `steps + 1` punten [x, y] van 0 tot 1, x de tijd in de fade
 *  (0 is het begin van de region of van de fade uit), y van 0 (stil) tot 1 (vol). */
export function fadeLine(s: FadeShape | undefined, out: boolean, steps = 24): [number, number][] {
  const n = isLinear(s) ? 1 : steps;
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = i / n;
    return [x, shapeGain(s, out ? 1 - x : x)];
  });
}
