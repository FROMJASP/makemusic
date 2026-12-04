// Chorus, flanger en phaser (docs/modfx.md, effectenlijst stap 3), tremolo en auto filter (stap 5): dezelfde rekensom als engine/src/fx/modfx.rs, regel
// voor regel in f64, als AudioWorklet voor de mixer en de export (geladen met de stemeffecten, voiceFx.ts). Altijd stereo:
// rechts loopt de LFO een kwart periode voor, zodat ook een mono spoor breed wordt. Afronden zoals Rust (half van nul af).
// Nagerekend in scripts/verify-modfx.ts; motor en export gelijk in verify:parity (variant modfx).

export const MOD_NODES = { chorus: "omd-chorus", flanger: "omd-flanger", phaser: "omd-phaser", tremolo: "omd-tremolo", autofilter: "omd-autofilter" } as const;
/** Vormen van de LFO en soorten filter zoals het effectvenster ze toont. */
export const LFO_SHAPE_NAMES = ["Sine", "Triangle", "Square"];
export const FILTER_NAMES = ["Low-pass", "High-pass", "Band-pass"];

/** De rekensom zelf, als tekst: de worklet en de controles gebruiken hem allebei. */
export const MOD_CORE = `
const M_TAU = 2 * Math.PI;
const mrnd = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
const mremE = (x, m) => { const r = x % m; return r < 0 ? r + m : r; };
// Een ringbuffer van 60 ms (een macht van twee), per kanaal.
function ringSize(sr) { let n = 1; while (n < Math.ceil(0.06 * sr) + 4) n *= 2; return n; }
// Lezen van \`d\` monsters terug (d >= 1, het nieuwste monster is w - 1), lineair tussen twee monsters.
function ringRead(ring, w, d) {
  const pos = w - d;
  const base = Math.floor(pos);
  const frac = pos - base;
  const n = ring.length;
  const i0 = mremE(base, n), i1 = (i0 + 1) % n;
  return ring[i0] + (ring[i1] - ring[i0]) * frac;
}
// Vertraging (chorus en flanger): de LFO tussen delay en delay + depth (ms), mix droog tegen nat, terugkoppeling van het natte.
class ModDelay {
  constructor(sr) {
    this.sr = Math.max(sr, 1);
    const n = ringSize(this.sr);
    this.ring = [new Float64Array(n), new Float64Array(n)];
    this.w = 0;
    this.phase = 0;
    // Geen nieuwe lijst per monster (de worklet zou anders voortdurend opruimen).
    this.o = [0, 0];
  }
  ch(c, x, depth, delay, fb, m) {
    const s = Math.sin(M_TAU * (this.phase + 0.25 * c));
    const d = Math.min(this.ring[0].length - 2, Math.max(1, ((delay + depth * (0.5 + 0.5 * s)) * this.sr) / 1000));
    const wet = ringRead(this.ring[c], this.w, d);
    this.ring[c][this.w] = x + fb * wet;
    return x * (1 - m) + wet * m;
  }
  tick(l, r, rate, depth, delay, feedback, mix) {
    const fb = Math.min(0.95, Math.max(-0.95, feedback / 100));
    const m = Math.min(1, Math.max(0, mix / 100));
    this.o[0] = this.ch(0, l, depth, delay, fb, m);
    this.o[1] = this.ch(1, r, depth, delay, fb, m);
    this.w = (this.w + 1) % this.ring[0].length;
    const next = this.phase + rate / this.sr;
    this.phase = next - Math.floor(next);
    return this.o;
  }
}
// Phaser: 2 tot 8 allpass-trappen van de eerste orde (bilineair), de frequentie zwaait tot twee octaven rond freq.
class ModPhaser {
  constructor(sr) {
    this.sr = Math.max(sr, 1);
    this.z = [new Float64Array(8), new Float64Array(8)];
    this.last = [0, 0];
    this.phase = 0;
    this.o = [0, 0];
  }
  ch(c, x, depth, freq, fb, n, m) {
    const s = Math.sin(M_TAU * (this.phase + 0.25 * c));
    const f = Math.min(0.45 * this.sr, Math.max(20, freq * Math.pow(2, (2 * depth * s) / 100)));
    const t = Math.tan((Math.PI * f) / this.sr);
    const a = (t - 1) / (t + 1);
    let v = x + fb * this.last[c];
    const z = this.z[c];
    for (let k = 0; k < n; k++) {
      const y = a * v + z[k];
      z[k] = v - a * y;
      v = y;
    }
    this.last[c] = v;
    return x * (1 - m) + v * m;
  }
  tick(l, r, rate, depth, freq, feedback, stages, mix) {
    const fb = Math.min(0.9, Math.max(0, feedback / 100));
    const m = Math.min(1, Math.max(0, mix / 100));
    const n = Math.min(8, Math.max(2, mrnd(stages)));
    this.o[0] = this.ch(0, l, depth, freq, fb, n, m);
    this.o[1] = this.ch(1, r, depth, freq, fb, n, m);
    const next = this.phase + rate / this.sr;
    this.phase = next - Math.floor(next);
    return this.o;
  }
}
// De LFO van tremolo en auto filter: -1 tot 1 op fase p. 0 sinus, 1 driehoek (0 op 0, 1 op een kwart), 2 een zachte
// blokgolf (tanh(4 sin) / tanh(4), zonder tikken).
function lfoWave(p, shape) {
  const k = Math.min(2, Math.max(0, mrnd(shape)));
  if (k === 1) return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
  const s = Math.sin(M_TAU * p);
  return k === 2 ? Math.tanh(4 * s) / Math.tanh(4) : s;
}
// Tremolo: versterking 1 - depth * (1 - u), u = (1 + lfo) / 2. Rechts loopt de LFO spread graden voor (180: autopan).
class ModTrem {
  constructor(sr) {
    this.sr = Math.max(sr, 1);
    this.phase = 0;
    this.o = [0, 0];
  }
  tick(l, r, rate, depth, shape, spread) {
    const d = Math.min(1, Math.max(0, depth / 100));
    const pr = this.phase + spread / 360;
    const ul = 0.5 + 0.5 * lfoWave(this.phase, shape);
    const ur = 0.5 + 0.5 * lfoWave(pr - Math.floor(pr), shape);
    this.o[0] = l * (1 - d * (1 - ul));
    this.o[1] = r * (1 - d * (1 - ur));
    const next = this.phase + rate / this.sr;
    this.phase = next - Math.floor(next);
    return this.o;
  }
}
// Auto filter: een TPT state-variable filter (Zavalishin, Simper; stabiel als de frequentie per monster verandert). De
// frequentie zwaait depth octaven rond freq; laagdoorlaat, hoogdoorlaat of banddoorlaat (k maal de band, top 1).
class ModFilter {
  constructor(sr) {
    this.sr = Math.max(sr, 1);
    this.ic = new Float64Array(4);
    this.phase = 0;
    this.o = [0, 0];
  }
  ch(c, x, kind, f, k, m) {
    const g = Math.tan((Math.PI * f) / this.sr);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const ic1 = this.ic[2 * c], ic2 = this.ic[2 * c + 1];
    const v3 = x - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    this.ic[2 * c] = 2 * v1 - ic1;
    this.ic[2 * c + 1] = 2 * v2 - ic2;
    const y = kind === 1 ? x - k * v1 - v2 : kind === 2 ? k * v1 : v2;
    return x * (1 - m) + y * m;
  }
  tick(l, r, type, freq, depth, rate, q, spread, mix) {
    const kind = Math.min(2, Math.max(0, mrnd(type)));
    const k = 1 / Math.min(20, Math.max(0.1, q));
    const m = Math.min(1, Math.max(0, mix / 100));
    const top = 0.45 * this.sr;
    const pr = this.phase + spread / 360;
    const fl = Math.min(top, Math.max(20, freq * Math.pow(2, depth * Math.sin(M_TAU * this.phase))));
    const fr = Math.min(top, Math.max(20, freq * Math.pow(2, depth * Math.sin(M_TAU * (pr - Math.floor(pr))))));
    this.o[0] = this.ch(0, l, kind, fl, k, m);
    this.o[1] = this.ch(1, r, kind, fr, k, m);
    const next = this.phase + rate / this.sr;
    this.phase = next - Math.floor(next);
    return this.o;
  }
}
`;

const worklet = (name: string, node: string, core: string, params: [string, number, number, number][], call: string) => `
class ${name} extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [${params.map(([n, d, lo, hi]) => `{ name: "${n}", defaultValue: ${d}, minValue: ${lo}, maxValue: ${hi}, automationRate: "a-rate" }`).join(", ")}];
  }
  constructor() {
    super();
    this.t = new ${core}(sampleRate);
  }
  process(inputs, outputs, params) {
    const out = outputs[0], n = out[0].length;
    const x = inputs[0] && inputs[0].length ? inputs[0] : null;
    const v = (a, i) => (a.length > 1 ? a[i] : a[0]);
    for (let i = 0; i < n; i++) {
      const l = x ? x[0][i] : 0, r = x ? (x[1] ?? x[0])[i] : 0;
      const o = this.t.tick(l, r, ${call});
      out[0][i] = o[0];
      if (out[1]) out[1][i] = o[1];
    }
    return true;
  }
}
registerProcessor("${node}", ${name});
`;

/** De worklets: altijd stereo (een mono ingang wordt links en rechts gelijk), zoals de motor. */
export const MOD_SOURCE = `
${MOD_CORE}
${worklet("Chorus", MOD_NODES.chorus, "ModDelay", [["rate", 0.8, 0.05, 5], ["depth", 3, 0, 10], ["delay", 15, 5, 30], ["mix", 50, 0, 100]], "v(params.rate, i), v(params.depth, i), v(params.delay, i), 0, v(params.mix, i)")}
${worklet("Flanger", MOD_NODES.flanger, "ModDelay", [["rate", 0.25, 0.05, 5], ["depth", 2, 0, 5], ["delay", 1, 0.1, 10], ["feedback", 50, -95, 95], ["mix", 50, 0, 100]], "v(params.rate, i), v(params.depth, i), v(params.delay, i), v(params.feedback, i), v(params.mix, i)")}
${worklet("Phaser", MOD_NODES.phaser, "ModPhaser", [["rate", 0.4, 0.05, 5], ["depth", 70, 0, 100], ["freq", 800, 100, 4000], ["feedback", 40, 0, 90], ["stages", 4, 2, 8], ["mix", 50, 0, 100]], "v(params.rate, i), v(params.depth, i), v(params.freq, i), v(params.feedback, i), v(params.stages, i), v(params.mix, i)")}
${worklet("Tremolo", MOD_NODES.tremolo, "ModTrem", [["rate", 4, 0.1, 20], ["depth", 50, 0, 100], ["shape", 0, 0, 2], ["spread", 0, 0, 180]], "v(params.rate, i), v(params.depth, i), v(params.shape, i), v(params.spread, i)")}
${worklet("AutoFilter", MOD_NODES.autofilter, "ModFilter", [["type", 0, 0, 2], ["freq", 800, 50, 15000], ["depth", 2, 0, 4], ["rate", 0.5, 0.05, 10], ["q", 2, 0.5, 10], ["spread", 0, 0, 180], ["mix", 100, 0, 100]], "v(params.type, i), v(params.freq, i), v(params.depth, i), v(params.rate, i), v(params.q, i), v(params.spread, i), v(params.mix, i)")}
`;

type Tick = (l: number, r: number, ...p: number[]) => number[];
let made: { ModDelay: new (sr: number) => { tick: Tick }; ModPhaser: new (sr: number) => { tick: Tick }; ModTrem: new (sr: number) => { tick: Tick }; ModFilter: new (sr: number) => { tick: Tick }; lfoWave: (p: number, shape: number) => number } | null = null;
/** Dezelfde code buiten de worklet (controles). */
export function modCore() {
  made ??= new Function(`${MOD_CORE}; return { ModDelay, ModPhaser, ModTrem, ModFilter, lfoWave };`)() as typeof made;
  return made!;
}
