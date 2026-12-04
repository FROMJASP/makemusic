// Toonhoogtecorrectie (docs/pitchcorrect.md): dezelfde rekensom als engine/src/fx/tune.rs, regel voor regel in f64,
// als AudioWorklet voor de mixer en de export (geladen met de stemeffecten, voiceFx.ts). Afronden zoals Rust (half van
// nul af), rest zoals rem_euclid. Nagerekend in scripts/verify-tune.ts; motor en export gelijk in verify:parity (tune).

export const TUNE_NODE = "omd-tune";
/** De namen van de grondtonen en toonladders zoals het effectvenster ze toont. */
export const KEY_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const SCALE_NAMES = ["Chromatic", "Major", "Minor"];

/** De rekensom zelf, als tekst: de worklet en de controles gebruiken hem allebei. */
export const TUNE_CORE = `
const T_HOP = 256, T_WIN = 512, T_ANA = 2048, T_RING = 4096, T_THRESHOLD = 0.15, T_QUIET = 1e-7;
const rnd = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
const remE = (x, m) => { const r = x % m; return r < 0 ? r + m : r; };
function inScale(scale, step) {
  const s = remE(step, 12);
  const k = rnd(scale);
  if (k === 1) return s === 0 || s === 2 || s === 4 || s === 5 || s === 7 || s === 9 || s === 11;
  if (k === 2) return s === 0 || s === 2 || s === 3 || s === 5 || s === 7 || s === 8 || s === 10;
  return true;
}
function targetNote(m, key, scale) {
  const k = rnd(key), c = rnd(m);
  let best = c, dist = Infinity;
  for (let n = c - 3; n <= c + 3; n++) {
    if (inScale(scale, n - k)) {
      const d = Math.abs(n - m);
      if (d < dist - 1e-12) { dist = d; best = n; }
    }
  }
  return best;
}
class TuneCore {
  constructor(sr) {
    this.sr = Math.max(sr, 1);
    this.minTau = Math.max(Math.floor(this.sr / 1000), 2);
    this.maxTau = Math.min(Math.ceil(this.sr / 70), T_ANA - T_WIN - 2);
    this.ana = new Float64Array(T_ANA);
    this.anaPos = 0;
    this.count = 0;
    this.d = new Float64Array(T_ANA);
    this.ringL = new Float64Array(T_RING);
    this.ringR = new Float64Array(T_RING);
    this.w = 0;
    this.phi = 0;
    this.period = this.sr / 200;
    this.win = [2 * this.period, 2 * this.period];
    this.ratio = 1;
    this.step = 0;
  }
  detect() {
    const need = T_WIN + this.maxTau;
    const start = (this.anaPos + T_ANA - need) % T_ANA;
    const a = this.ana;
    let energy = 0;
    for (let j = 0; j < T_WIN; j++) { const v = a[(start + j) % T_ANA]; energy += v * v; }
    if (energy / T_WIN <= T_QUIET) return null;
    let sum = 0;
    this.d[0] = 1;
    for (let tau = 1; tau <= this.maxTau; tau++) {
      let acc = 0;
      for (let j = 0; j < T_WIN; j++) {
        const diff = a[(start + j) % T_ANA] - a[(start + j + tau) % T_ANA];
        acc += diff * diff;
      }
      sum += acc;
      this.d[tau] = sum > 0 ? (acc * tau) / sum : 1;
    }
    let tau = this.minTau;
    while (tau < this.maxTau) {
      if (this.d[tau] < T_THRESHOLD) {
        while (tau + 1 < this.maxTau && this.d[tau + 1] < this.d[tau]) tau++;
        const p = this.d[tau - 1], b = this.d[tau], c = this.d[tau + 1];
        const den = p - 2 * b + c;
        const shift = den !== 0 ? Math.min(1, Math.max(-1, (p - c) / (2 * den))) : 0;
        return tau + shift;
      }
      tau++;
    }
    return null;
  }
  read(ring, delay) {
    const pos = this.w - 1 - delay;
    const base = Math.floor(pos);
    const frac = pos - base;
    const i0 = remE(base, T_RING), i1 = (i0 + 1) % T_RING;
    return ring[i0] + (ring[i1] - ring[i0]) * frac;
  }
  tick(l, r, key, scale, speed, amount) {
    this.ana[this.anaPos] = (l + r) * 0.5;
    this.anaPos = (this.anaPos + 1) % T_ANA;
    this.count++;
    if (this.count >= T_HOP) {
      this.count = 0;
      const found = this.detect();
      let goal = 1;
      if (found !== null) {
        this.period = found;
        const m = 69 + 12 * Math.log2(this.sr / found / 440);
        const t = targetNote(m, key, scale);
        goal = Math.pow(2, ((t - m) * Math.min(100, Math.max(0, amount))) / 100 / 12);
      }
      const k = speed <= 0 ? 1 : 1 - Math.exp(-T_HOP / (speed * 0.001 * this.sr));
      const next = this.ratio + (goal - this.ratio) * k;
      this.step = (next - this.ratio) / T_HOP;
    }
    this.ratio += this.step;
    this.ringL[this.w] = l;
    this.ringR[this.w] = r;
    this.w = (this.w + 1) % T_RING;
    let ol = 0, or = 0;
    for (let k = 0; k < 2; k++) {
      const v = this.phi + 0.5 * k;
      const ph = v - Math.floor(v);
      const delay = ph * this.win[k];
      const g = 0.5 - 0.5 * Math.cos(2 * Math.PI * ph);
      ol += g * this.read(this.ringL, delay);
      or += g * this.read(this.ringR, delay);
    }
    const before = this.phi;
    const avg = 0.5 * (this.win[0] + this.win[1]);
    const raw = before + (1 - this.ratio) / avg;
    const fresh = Math.min(T_RING / 2, Math.max(2 * this.minTau, 2 * this.period));
    if (Math.floor(raw) !== Math.floor(before)) this.win[0] = fresh;
    if (Math.floor(raw + 0.5) !== Math.floor(before + 0.5)) this.win[1] = fresh;
    this.phi = remE(raw, 1);
    return [ol, or];
  }
}
`;

/** De worklet: altijd stereo (een mono ingang wordt links en rechts gelijk), zoals de motor. */
export const TUNE_SOURCE = `
${TUNE_CORE}
class Tune extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "key", defaultValue: 0, minValue: 0, maxValue: 11, automationRate: "a-rate" },
      { name: "scale", defaultValue: 0, minValue: 0, maxValue: 2, automationRate: "a-rate" },
      { name: "speed", defaultValue: 20, minValue: 0, maxValue: 400, automationRate: "a-rate" },
      { name: "amount", defaultValue: 100, minValue: 0, maxValue: 100, automationRate: "a-rate" },
    ];
  }
  constructor() {
    super();
    this.t = new TuneCore(sampleRate);
  }
  process(inputs, outputs, params) {
    const out = outputs[0], n = out[0].length;
    const x = inputs[0] && inputs[0].length ? inputs[0] : null;
    const v = (a, i) => (a.length > 1 ? a[i] : a[0]);
    for (let i = 0; i < n; i++) {
      const l = x ? x[0][i] : 0, r = x ? (x[1] ?? x[0])[i] : 0;
      const [a, b] = this.t.tick(l, r, v(params.key, i), v(params.scale, i), v(params.speed, i), v(params.amount, i));
      out[0][i] = a;
      if (out[1]) out[1][i] = b;
    }
    return true;
  }
}
registerProcessor("${TUNE_NODE}", Tune);
`;

type Core = { tick(l: number, r: number, key: number, scale: number, speed: number, amount: number): [number, number]; detect(): number | null; ana: Float64Array; anaPos: number; maxTau: number };
let made: { TuneCore: new (sr: number) => Core; targetNote: (m: number, key: number, scale: number) => number } | null = null;
/** Dezelfde code buiten de worklet (controles, en later de grafische editor). */
export function tuneCore() {
  made ??= new Function(`${TUNE_CORE}; return { TuneCore, targetNote };`)() as typeof made;
  return made!;
}
