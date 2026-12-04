// Saturatie en distortie (docs/saturate.md, effectenlijst stap 4): tape (tanh), buis (asymmetrisch, met DC-blokker) en
// harde clip, met 4x oversampling. Dezelfde rekensom als engine/src/fx/satfx.rs, regel voor regel in f64, als AudioWorklet
// voor de mixer en de export (geladen met de stemeffecten, voiceFx.ts). Nagerekend in scripts/verify-satfx.ts; motor en
// export gelijk in verify:parity (variant sat).

export const SAT_NODES = { saturate: "omd-saturate" } as const;
/** De soorten zoals het effectvenster ze toont. */
export const SAT_MODES = ["Tape", "Tube", "Hard clip"];
/** Vertraging van het oversamplen (twee FIR's van 193 tikken op 4x): het droge signaal wacht even lang. */
export const SAT_LATENCY = 48;

/** De rekensom zelf, als tekst: de worklet en de controles gebruiken hem allebei. */
export const SAT_CORE = `
const S_OS = 4, S_TAPS = 193, S_PHASE = 49, S_LAT = 48, S_BETA = 8, S_FC = 0.1175;
const srnd = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
// Bessel I0 als reeks, altijd 40 termen (zelfde optelling als de motor).
function satI0(x) {
  let sum = 1, term = 1;
  for (let k = 1; k <= 40; k++) { term *= (x / 2 / k) * (x / 2 / k); sum += term; }
  return sum;
}
// Een laagdoorlaat met een Kaiser-venster (beta 8, ongeveer 80 dB): kantelpunt 0,1175 van de hoge samplerate, dus bij
// 48 kHz doorlaat tot ongeveer 20 kHz en sperren vanaf ongeveer 25 kHz.
function satKernel() {
  const h = new Float64Array(S_TAPS);
  const mid = (S_TAPS - 1) / 2;
  const i0b = satI0(S_BETA);
  for (let i = 0; i < S_TAPS; i++) {
    const t = i - mid;
    const sinc = t === 0 ? 2 * S_FC : Math.sin(2 * Math.PI * S_FC * t) / (Math.PI * t);
    const u = (2 * i) / (S_TAPS - 1) - 1;
    h[i] = sinc * (satI0(S_BETA * Math.sqrt(Math.max(0, 1 - u * u))) / i0b);
  }
  return h;
}
class SatCore {
  constructor(sr) {
    this.sr = Math.max(sr, 1);
    const h = satKernel();
    // Omhoog: per tak k de tikken k, k + 4, ..., elk op som 1 (een constante blijft precies die constante).
    this.up = [];
    for (let k = 0; k < S_OS; k++) {
      const g = new Float64Array(S_PHASE);
      let sum = 0;
      for (let q = 0; q < S_PHASE; q++) { const i = k + S_OS * q; g[q] = i < S_TAPS ? h[i] : 0; sum += g[q]; }
      for (let q = 0; q < S_PHASE; q++) g[q] /= sum;
      this.up.push(g);
    }
    // Omlaag: dezelfde kern op som 1.
    let sum = 0;
    for (let i = 0; i < S_TAPS; i++) sum += h[i];
    this.down = new Float64Array(S_TAPS);
    for (let i = 0; i < S_TAPS; i++) this.down[i] = h[i] / sum;
    this.xs = [new Float64Array(S_PHASE), new Float64Array(S_PHASE)];
    this.zs = [new Float64Array(S_TAPS), new Float64Array(S_TAPS)];
    this.dry = [new Float64Array(S_LAT), new Float64Array(S_LAT)];
    this.xi = 0;
    this.zi = 0;
    this.di = 0;
    this.dc = [0, 0, 0, 0];
    this.lp = [0, 0];
    this.o = [0, 0];
  }
  shape(v, mode) {
    if (mode === 2) return Math.min(1, Math.max(-1, v));
    if (mode === 1) return Math.tanh(v + 0.25) - Math.tanh(0.25);
    return Math.tanh(v);
  }
  ch(c, x, mode, g, tone, out, m) {
    const xs = this.xs[c], zs = this.zs[c];
    xs[this.xi] = x;
    // Vier monsters op 4x, elk door de vorm, in de geschiedenis van de tweede FIR.
    let zi = this.zi;
    for (let k = 0; k < S_OS; k++) {
      const g4 = this.up[k];
      let acc = 0;
      for (let q = 0; q < S_PHASE; q++) acc += g4[q] * xs[(this.xi - q + S_PHASE) % S_PHASE];
      zs[zi] = this.shape(acc * g, mode);
      zi = (zi + 1) % S_TAPS;
    }
    // Terug naar de gewone samplerate: monster 4n (de eerste van de vier); elke FIR is 96 hoge monsters, samen precies
    // 48 gewone monsters vertraging.
    const newest = (zi - S_OS + S_TAPS) % S_TAPS;
    let y = 0;
    for (let i = 0; i < S_TAPS; i++) y += this.down[i] * zs[(newest - i + S_TAPS) % S_TAPS];
    if (mode === 1) {
      // De buis maakt gelijkstroom: een hoogdoorlaat van 10 Hz.
      const r = 1 - (2 * Math.PI * 10) / this.sr;
      const v = y - this.dc[2 * c] + r * this.dc[2 * c + 1];
      this.dc[2 * c] = y;
      this.dc[2 * c + 1] = v;
      y = v;
    }
    if (tone < 20000) {
      const a = Math.exp((-2 * Math.PI * tone) / this.sr);
      this.lp[c] = (1 - a) * y + a * this.lp[c];
      y = this.lp[c];
    }
    const d = this.dry[c][this.di];
    this.dry[c][this.di] = x;
    return d * (1 - m) + y * out * m;
  }
  tick(l, r, mode, drive, tone, output, mix) {
    const md = Math.min(2, Math.max(0, srnd(mode)));
    const g = Math.pow(10, drive / 20);
    const out = Math.pow(10, output / 20);
    const m = Math.min(1, Math.max(0, mix / 100));
    this.o[0] = this.ch(0, l, md, g, tone, out, m);
    this.o[1] = this.ch(1, r, md, g, tone, out, m);
    this.xi = (this.xi + 1) % S_PHASE;
    this.zi = (this.zi + S_OS) % S_TAPS;
    this.di = (this.di + 1) % S_LAT;
    return this.o;
  }
}
`;

/** De worklet: altijd stereo (een mono ingang wordt links en rechts gelijk), zoals de motor. */
export const SAT_SOURCE = `
${SAT_CORE}
class Saturate extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "mode", defaultValue: 0, minValue: 0, maxValue: 2, automationRate: "a-rate" },
      { name: "drive", defaultValue: 12, minValue: 0, maxValue: 36, automationRate: "a-rate" },
      { name: "tone", defaultValue: 20000, minValue: 1000, maxValue: 20000, automationRate: "a-rate" },
      { name: "output", defaultValue: 0, minValue: -24, maxValue: 12, automationRate: "a-rate" },
      { name: "mix", defaultValue: 100, minValue: 0, maxValue: 100, automationRate: "a-rate" },
    ];
  }
  constructor() {
    super();
    this.t = new SatCore(sampleRate);
  }
  process(inputs, outputs, params) {
    const out = outputs[0], n = out[0].length;
    const x = inputs[0] && inputs[0].length ? inputs[0] : null;
    const v = (a, i) => (a.length > 1 ? a[i] : a[0]);
    for (let i = 0; i < n; i++) {
      const l = x ? x[0][i] : 0, r = x ? (x[1] ?? x[0])[i] : 0;
      const o = this.t.tick(l, r, v(params.mode, i), v(params.drive, i), v(params.tone, i), v(params.output, i), v(params.mix, i));
      out[0][i] = o[0];
      if (out[1]) out[1][i] = o[1];
    }
    return true;
  }
}
registerProcessor("${SAT_NODES.saturate}", Saturate);
`;

let made: { SatCore: new (sr: number) => { tick(l: number, r: number, ...p: number[]): number[] } } | null = null;
/** Dezelfde code buiten de worklet (controles). */
export function satCore() {
  made ??= new Function(`${SAT_CORE}; return { SatCore };`)() as typeof made;
  return made!;
}
