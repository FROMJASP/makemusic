// De parametrische EQ met acht banden (docs/effects.md), zoals Pro-Q of de Channel EQ van Logic. Elke band is een
// klok, een plank (laag of hoog), een cut (laag of hoog, 12 tot 48 dB per octaaf) of een notch. Zonder React en
// zonder Web Audio: de browser (effects.ts) en de motor (engine/src/fx/eq.rs) bouwen uit dezelfde trappen
// (`eqStages`) dezelfde biquads, zodat export en motor gelijk klinken.
//
// Parameters per band n (1 tot 8): `b<n>on` (0/1), `b<n>type` (EQ_TYPES), `b<n>freq` (Hz), `b<n>gain` (dB), `b<n>q`
// (gewone Q; bij een plank niet gebruikt, zoals de BiquadFilterNode), `b<n>slope` (12, 24, 36 of 48, alleen cuts).
// Daarna `out` (dB). Alleen frequentie en gain zijn te automatiseren: de rest verandert de opbouw.

export const EQ_BANDS = 8;

/** Bandsoorten, als getal in `b<n>type`. */
export const EQ_TYPES = ["bell", "lowShelf", "highShelf", "lowCut", "highCut", "notch"] as const;
export type EqType = (typeof EQ_TYPES)[number];

export interface EqBand {
  on: boolean;
  type: EqType;
  freq: number;
  gain: number;
  q: number;
  slope: number;
}

/** Hoe een band begint in een nieuwe EQ: de indeling van Logic (cut, plank, vier klokken, plank, cut). */
export const EQ_DEFAULT: EqBand[] = [
  { on: false, type: "lowCut", freq: 30, gain: 0, q: Math.SQRT1_2, slope: 24 },
  { on: true, type: "lowShelf", freq: 100, gain: 0, q: 1, slope: 12 },
  { on: true, type: "bell", freq: 250, gain: 0, q: 1, slope: 12 },
  { on: true, type: "bell", freq: 1000, gain: 0, q: 1, slope: 12 },
  { on: true, type: "bell", freq: 2500, gain: 0, q: 1, slope: 12 },
  { on: true, type: "bell", freq: 6000, gain: 0, q: 1, slope: 12 },
  { on: true, type: "highShelf", freq: 10000, gain: 0, q: 1, slope: 12 },
  { on: false, type: "highCut", freq: 18000, gain: 0, q: Math.SQRT1_2, slope: 24 },
];

export const EQ_SLOPES = [12, 24, 36, 48];
export const EQ_FREQ = { min: 20, max: 20000 };
export const EQ_GAIN = { min: -24, max: 24 };
export const EQ_Q = { min: 0.1, max: 18 };

const k = (n: number, what: string) => `b${n}${what}`;

/** De parameterlijst voor EFFECTS (zelfde volgorde als Kind::Eq in de motor). */
export function eqParamSpecs() {
  const out: { key: string; min: number; max: number; step: number; def: number; unit: "dB" | "Hz" | "%"; auto?: false }[] = [];
  EQ_DEFAULT.forEach((b, i) => {
    const n = i + 1;
    out.push(
      { key: k(n, "on"), min: 0, max: 1, step: 1, def: b.on ? 1 : 0, unit: "%", auto: false },
      { key: k(n, "type"), min: 0, max: EQ_TYPES.length - 1, step: 1, def: EQ_TYPES.indexOf(b.type), unit: "%", auto: false },
      { key: k(n, "freq"), min: EQ_FREQ.min, max: EQ_FREQ.max, step: 1, def: b.freq, unit: "Hz" },
      { key: k(n, "gain"), min: EQ_GAIN.min, max: EQ_GAIN.max, step: 0.1, def: b.gain, unit: "dB" },
      { key: k(n, "q"), min: EQ_Q.min, max: EQ_Q.max, step: 0.01, def: b.q, unit: "%", auto: false },
      { key: k(n, "slope"), min: 12, max: 48, step: 12, def: b.slope, unit: "%", auto: false },
    );
  });
  out.push({ key: "out", min: -24, max: 24, step: 0.1, def: 0, unit: "dB", auto: false });
  return out;
}

const num = (p: Record<string, number>, key: string, def: number) => (Number.isFinite(p[key]) ? p[key] : def);

/** De banden uit de parameters van een effect (ontbrekende waarden: de standaard). */
export function eqBands(p: Record<string, number>): EqBand[] {
  return EQ_DEFAULT.map((d, i) => {
    const n = i + 1;
    const t = Math.round(num(p, k(n, "type"), EQ_TYPES.indexOf(d.type)));
    return {
      on: num(p, k(n, "on"), d.on ? 1 : 0) >= 0.5,
      type: EQ_TYPES[Math.max(0, Math.min(EQ_TYPES.length - 1, t))],
      freq: num(p, k(n, "freq"), d.freq),
      gain: num(p, k(n, "gain"), d.gain),
      q: num(p, k(n, "q"), d.q),
      slope: num(p, k(n, "slope"), d.slope),
    };
  });
}

/** Eén band terug in parameters. */
export function bandParams(n: number, b: EqBand): Record<string, number> {
  return { [k(n, "on")]: b.on ? 1 : 0, [k(n, "type")]: EQ_TYPES.indexOf(b.type), [k(n, "freq")]: b.freq, [k(n, "gain")]: b.gain, [k(n, "q")]: b.q, [k(n, "slope")]: b.slope };
}

/** Het aantal trappen (biquads) van een cut: een per 12 dB per octaaf, 1 tot 4. */
export const cutStages = (slope: number) => Math.max(1, Math.min(4, Math.round(slope / 12)));

/**
 * De resonantie (in dB, zoals de Q van een hoog- of laagdoorlaat in Web Audio) van trap `i` van een cut met `m`
 * trappen. Butterworth: trap i heeft Q = 1 / (2 cos((2i + 1) pi / (4m))); de laatste (de scherpste) krijgt de Q van
 * de band erbij als factor ten opzichte van 1/wortel 2. Met één trap is het gewoon de Q van de band.
 */
export function cutResonanceDb(q: number, i: number, m: number): number {
  const ql = m === 1 ? q : i === m - 1 ? (1 / (2 * Math.cos((Math.PI * (2 * i + 1)) / (4 * m)))) * (q / Math.SQRT1_2) : 1 / (2 * Math.cos((Math.PI * (2 * i + 1)) / (4 * m)));
  return 20 * Math.log10(ql);
}

/** Een biquad zoals de BiquadFilterNode hem kent. `q` is wat in de AudioParam Q komt. */
export interface EqStage {
  /** Welke band (1 tot 8): automation van frequentie en gain van die band gaat naar deze trap. */
  band: number;
  shape: "peaking" | "lowshelf" | "highshelf" | "highpass" | "lowpass" | "notch";
  freq: number;
  q: number;
  gain: number;
}

/** Alle trappen van een EQ, op volgorde (band 1 eerst). Uitgezette banden doen niet mee. */
export function eqStages(p: Record<string, number>): EqStage[] {
  const out: EqStage[] = [];
  eqBands(p).forEach((b, i) => {
    if (!b.on) return;
    const band = i + 1;
    if (b.type === "lowCut" || b.type === "highCut") {
      const m = cutStages(b.slope);
      for (let s = 0; s < m; s++) out.push({ band, shape: b.type === "lowCut" ? "highpass" : "lowpass", freq: b.freq, q: cutResonanceDb(b.q, s, m), gain: 0 });
    } else if (b.type === "bell") out.push({ band, shape: "peaking", freq: b.freq, q: b.q, gain: b.gain });
    else if (b.type === "notch") out.push({ band, shape: "notch", freq: b.freq, q: b.q, gain: 0 });
    else out.push({ band, shape: b.type === "lowShelf" ? "lowshelf" : "highshelf", freq: b.freq, q: b.q, gain: b.gain });
  });
  return out;
}

/** Wat bepaalt hoe de keten eruitziet (aan/uit, soort, helling per band): een andere vorm bouwt opnieuw. */
export const eqShape = (p: Record<string, number>) =>
  eqBands(p)
    .map((b) => (b.on ? `${b.type}${b.type.endsWith("Cut") ? cutStages(b.slope) : ""}` : "-"))
    .join(",");

// ------------------------------------------------------------------------------------------- omzetten

/** De EQ van voor 0.176.0 (vijf knoppen): highpass op lowCut (Q 1 dB), plank 120 Hz, klok midFreq (Q 0,9), plank 8 kHz. */
const OLD_KEYS = ["low", "mid", "midFreq", "high", "lowCut"];
/** Oude parameter naar nieuwe: voor automationlijnen en modulatoren. */
export const OLD_EQ_KEY: Record<string, string> = { low: "b2gain", mid: "b3gain", midFreq: "b3freq", high: "b4gain", lowCut: "b1freq" };

export const isOldEq = (p: Record<string, number>) => !("b1type" in p) && OLD_KEYS.some((x) => x in p);

/**
 * De parameters van een oude EQ als acht banden, zo dat hij precies hetzelfde klinkt: band 1 een low cut van 12 dB
 * met de resonantie van 1 dB van vroeger (Q = 10^(1/20)), band 2 een lage plank op 120 Hz, band 3 een klok met Q 0,9,
 * band 4 een hoge plank op 8 kHz, de rest uit.
 */
export function upgradeEqParams(p: Record<string, number>): Record<string, number> {
  const v = (key: string, def: number) => num(p, key, def);
  const bands: EqBand[] = [
    { on: true, type: "lowCut", freq: v("lowCut", 20), gain: 0, q: 10 ** (1 / 20), slope: 12 },
    { on: true, type: "lowShelf", freq: 120, gain: v("low", 0), q: 1, slope: 12 },
    { on: true, type: "bell", freq: v("midFreq", 1000), gain: v("mid", 0), q: 0.9, slope: 12 },
    { on: true, type: "highShelf", freq: 8000, gain: v("high", 0), q: 1, slope: 12 },
    ...EQ_DEFAULT.slice(4).map((b) => ({ ...b, on: false })),
  ];
  return Object.assign({}, ...bands.map((b, i) => bandParams(i + 1, b)), { out: 0 });
}

interface FxLike {
  id: string;
  type: string;
  params: Record<string, number>;
  ab?: { on?: string; other?: { params?: Record<string, number> } } | unknown;
}

/** Eén insert omzetten (ook de andere A/B-stand). Geeft de oude id terug als er iets veranderde. */
function upgradeFx(e: FxLike): string | null {
  if (e.type !== "eq") return null;
  let changed = false;
  if (isOldEq(e.params)) {
    e.params = upgradeEqParams(e.params);
    changed = true;
  }
  const other = (e.ab as { other?: { params?: Record<string, number> } } | undefined)?.other;
  if (other?.params && isOldEq(other.params)) {
    other.params = upgradeEqParams(other.params);
    changed = true;
  }
  return changed ? e.id : null;
}

/** Automationlijnen en modulatoren van een omgezette EQ naar de nieuwe namen. */
function renameKeys(auto: Record<string, unknown> | undefined, ids: Set<string>) {
  if (!auto) return;
  for (const key of Object.keys(auto)) {
    const m = /^fx:(.+):([^:]+)$/.exec(key);
    if (!m || !ids.has(m[1]) || !OLD_EQ_KEY[m[2]]) continue;
    auto[`fx:${m[1]}:${OLD_EQ_KEY[m[2]]}`] = auto[key];
    delete auto[key];
  }
}
function renameMods(mods: { target?: string }[] | undefined, ids: Set<string>) {
  for (const md of mods ?? []) {
    const m = /^fx:(.+):([^:]+)$/.exec(md.target ?? "");
    if (m && ids.has(m[1]) && OLD_EQ_KEY[m[2]]) md.target = `fx:${m[1]}:${OLD_EQ_KEY[m[2]]}`;
  }
}

interface SongLike {
  tracks?: { inserts?: FxLike[]; automation?: Record<string, unknown>; mods?: { target?: string }[] }[];
  mix?: { masterInserts?: FxLike[]; masterAutomation?: Record<string, unknown>; masterMods?: { target?: string }[] };
  regions?: Record<string, { fx?: { chain?: FxLike[] } }[]>;
  pads?: Record<string, unknown>;
}

/**
 * Elke EQ van voor 0.176.0 in een project omzetten naar acht banden (inserts van sporen en master, effecten per
 * region, de andere A/B-stand), met zijn automation en modulatoren. Geeft terug of er iets veranderde. Het klinkt
 * daarna bit voor bit hetzelfde (verify:parity, variant effecten).
 */
export function upgradeEq(d: SongLike): boolean {
  let any = false;
  for (const t of d.tracks ?? []) {
    const ids = new Set((t.inserts ?? []).map(upgradeFx).filter((x): x is string => !!x));
    if (!ids.size) continue;
    any = true;
    renameKeys(t.automation, ids);
    renameMods(t.mods, ids);
  }
  if (d.mix) {
    const ids = new Set((d.mix.masterInserts ?? []).map(upgradeFx).filter((x): x is string => !!x));
    if (ids.size) {
      any = true;
      renameKeys(d.mix.masterAutomation, ids);
      renameMods(d.mix.masterMods, ids);
    }
  }
  for (const list of Object.values(d.regions ?? {})) for (const r of list ?? []) for (const e of r.fx?.chain ?? []) if (upgradeFx(e)) any = true;
  return any;
}

// ------------------------------------------------------------------------------------------- respons

/**
 * De coëfficiënten van één trap, met de formules van Chromium (biquad.cc), zoals engine/src/fx/biquad.rs. Voor de
 * curve in het venster; het geluid rekenen de BiquadFilterNode en de motor zelf.
 */
export function stageCoefs(s: EqStage, sr: number): [number, number, number, number, number] {
  const f = Math.max(0, Math.min(1, s.freq / (0.5 * sr)));
  const norm = (b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): [number, number, number, number, number] => [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  const PASS: [number, number, number, number, number] = [1, 0, 0, 0, 0];
  if (s.shape === "highpass" || s.shape === "lowpass") {
    const low = s.shape === "lowpass";
    if (f >= 1) return low ? PASS : [0, 0, 0, 0, 0];
    if (f <= 0) return low ? [0, 0, 0, 0, 0] : PASS;
    const res = 10 ** (s.q / 20);
    const th = Math.PI * f;
    const alpha = Math.sin(th) / (2 * res);
    const c = Math.cos(th);
    const beta = low ? (1 - c) / 2 : (1 + c) / 2;
    return norm(beta, low ? 2 * beta : -2 * beta, beta, 1 + alpha, -2 * c, 1 - alpha);
  }
  if (s.shape === "lowshelf" || s.shape === "highshelf") {
    const a = 10 ** (s.gain / 40);
    const low = s.shape === "lowshelf";
    if (f >= 1) return low ? [a * a, 0, 0, 0, 0] : PASS;
    if (f <= 0) return low ? PASS : [a * a, 0, 0, 0, 0];
    const w0 = Math.PI * f;
    const alpha = 0.5 * Math.sin(w0) * Math.sqrt((a + 1 / a) * (1 / 1 - 1) + 2);
    const c = Math.cos(w0);
    const k2 = 2 * Math.sqrt(a) * alpha;
    const ap = a + 1, am = a - 1;
    return low
      ? norm(a * (ap - am * c + k2), 2 * a * (am - ap * c), a * (ap - am * c - k2), ap + am * c + k2, -2 * (am + ap * c), ap + am * c - k2)
      : norm(a * (ap + am * c + k2), -2 * a * (am + ap * c), a * (ap + am * c - k2), ap - am * c + k2, 2 * (am - ap * c), ap - am * c - k2);
  }
  const q = Math.max(0, s.q);
  if (!(f > 0 && f < 1)) return PASS;
  if (s.shape === "notch") {
    if (q <= 0) return [0, 0, 0, 0, 0];
    const w0 = Math.PI * f;
    const alpha = Math.sin(w0) / (2 * q);
    const c = Math.cos(w0);
    return norm(1, -2 * c, 1, 1 + alpha, -2 * c, 1 - alpha);
  }
  const a = 10 ** (s.gain / 40);
  if (q <= 0) return [a * a, 0, 0, 0, 0];
  const w0 = Math.PI * f;
  const alpha = Math.sin(w0) / (2 * q);
  const c = Math.cos(w0);
  return norm(1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a);
}

/** De versterking van één trap op `hz`, in dB. */
export function stageDb(c: [number, number, number, number, number], hz: number, sr: number): number {
  const w = (2 * Math.PI * hz) / sr;
  const [b0, b1, b2, a1, a2] = c;
  const nr = b0 + b1 * Math.cos(w) + b2 * Math.cos(2 * w);
  const ni = -b1 * Math.sin(w) - b2 * Math.sin(2 * w);
  const dr = 1 + a1 * Math.cos(w) + a2 * Math.cos(2 * w);
  const di = -a1 * Math.sin(w) - a2 * Math.sin(2 * w);
  return 10 * Math.log10(Math.max(1e-30, (nr * nr + ni * ni) / Math.max(1e-30, dr * dr + di * di)));
}

/** De hele EQ op `hz` (met `out`), in dB. */
export function eqResponseDb(p: Record<string, number>, hz: number, sr = 48000): number {
  return eqStages(p).reduce((s, st) => s + stageDb(stageCoefs(st, sr), hz, sr), num(p, "out", 0));
}

/** De curve van één band (alle trappen van die band) op `hz`, in dB. */
export function bandResponseDb(p: Record<string, number>, band: number, hz: number, sr = 48000): number {
  return eqStages(p)
    .filter((s) => s.band === band)
    .reduce((s, st) => s + stageDb(stageCoefs(st, sr), hz, sr), 0);
}
