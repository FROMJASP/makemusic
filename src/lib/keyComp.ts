// De compressor met een sidechain voor de mixer en de export. Web Audio heeft geen
// compressor met een sleutel-ingang, dus dit is dezelfde rekensom als de
// DynamicsCompressorNode van Chromium (en engine/src/fx/compressor.rs, regel voor
// regel), als AudioWorklet: ingang 0 is het geluid, ingang 1 de sleutel. De
// omhullende volgt de sleutel, het geluid komt 6 ms later (net als zonder sleutel).
// Zonder sleutel bij een effect gebruikt effects.ts gewoon de DynamicsCompressorNode.

import { VOICE_SOURCE } from "./voiceFx";

export const KEY_COMP = "omd-key-comp";

// Draait in de AudioWorkletGlobalScope: geen imports, alles hierin.
const SOURCE = `
const PRE_DELAY = 0.006, MAXP = 1024, MASK = MAXP - 1;
const RZ = [0.09, 0.16, 0.42, 0.98];
const base = (a) => a[0] * RZ[0] + a[1] * RZ[1] + a[2] * RZ[2] + a[3] * RZ[3];
const A = base([0.9999999999999998, 1.8432219684323923e-16, -1.9373394351676423e-16, 8.824516011816245e-18]);
const B = base([-1.5788320352845888, 2.3305837032074286, -0.9141194204840429, 0.1623677525612032]);
const C = base([0.5334142869106424, -1.272736789213631, 0.9258856042207512, -0.18656310191776226]);
const D = base([0.08783463138207234, -0.1694162967925622, 0.08588057951595272, -0.00429891410546283]);
const E = base([-0.042416883008123074, 0.1115693827987602, -0.09764676325265872, 0.028494263462021576]);
const SAT_RELEASE = 0.0025, PI_2 = Math.PI / 2;
const MIN_POS = 1.1754943508222875e-38;
const f = Math.fround;
const linToDb = (x) => f(20 * Math.log10(x));
const dbToLin = (db) => f(Math.pow(10, 0.05 * db));
const fin = (x, d) => (Number.isFinite(x) ? x : d);

class KeyComp extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "threshold", defaultValue: -24, minValue: -100, maxValue: 0, automationRate: "k-rate" },
      { name: "knee", defaultValue: 30, minValue: 0, maxValue: 40, automationRate: "k-rate" },
      { name: "ratio", defaultValue: 12, minValue: 1, maxValue: 20, automationRate: "k-rate" },
      { name: "attack", defaultValue: 0.003, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "release", defaultValue: 0.25, minValue: 0, maxValue: 1, automationRate: "k-rate" },
    ];
  }
  constructor() {
    super();
    this.sr = sampleRate;
    this.pre = [new Float32Array(MAXP), new Float32Array(MAXP)];
    this.read = 0;
    this.write = Math.min(Math.floor(PRE_DELAY * this.sr), MAXP - 1);
    this.det = 0; this.gain = 1; this.maxAttack = -1;
    this.ratio = -1; this.slope = -1; this.linT = -1; this.dbT = -1; this.dbKnee = -1;
    this.kneeT = -1; this.dbKneeT = -1; this.dbYKneeT = -1; this.knee = -1;
    this.k = 1; this.post = 1; this.attackF = 1; this.satRel = 1; this.rel = [0, 0, 0, 0, 0];
    this.rate = 0; this.scaled = 0;
  }
  kneeCurve(x, k) {
    if (x < this.linT) return x;
    return f(this.linT + f(1 - f(Math.exp(-k * (x - this.linT)))) / k);
  }
  saturate(x, k) {
    if (x < this.kneeT) return this.kneeCurve(x, k);
    const dbX = linToDb(x);
    return dbToLin(f(this.dbYKneeT + f(this.slope * f(dbX - this.dbKneeT))));
  }
  kAtSlope(desired) {
    const dbX = f(this.dbT + this.dbKnee);
    const x = dbToLin(dbX);
    let x2 = 1, dbX2 = 0;
    if (!(x < this.linT)) { x2 = f(x * 1.001); dbX2 = linToDb(x2); }
    let minK = 0.1, maxK = 10000, k = 5, slope = 1;
    for (let i = 0; i < 15; i++) {
      if (!(x < this.linT)) {
        const y = linToDb(this.kneeCurve(x, k));
        const y2 = linToDb(this.kneeCurve(x2, k));
        slope = f(f(y2 - y) / f(dbX2 - dbX));
      }
      if (slope < desired) maxK = k; else minK = k;
      k = f(Math.sqrt(f(minK * maxK)));
    }
    return k;
  }
  curve(dbT, dbKnee, ratio) {
    if (dbT !== this.dbT || dbKnee !== this.dbKnee || ratio !== this.ratio) {
      this.dbT = dbT; this.linT = dbToLin(dbT); this.dbKnee = dbKnee; this.ratio = ratio;
      this.slope = f(1 / ratio);
      const k = this.kAtSlope(f(1 / ratio));
      this.dbKneeT = f(dbT + dbKnee);
      this.kneeT = dbToLin(this.dbKneeT);
      this.dbYKneeT = linToDb(this.kneeCurve(this.kneeT, k));
      this.knee = k;
    }
    return this.knee;
  }
  quantum(t, kn, r, at, rl) {
    const k = this.curve(f(t), f(kn), f(r));
    this.k = k;
    this.post = f(Math.pow(f(1 / this.saturate(1, k)), 0.6));
    this.attackF = f(Math.max(f(at), 0.001) * this.sr);
    const relF = f(this.sr * f(rl));
    this.satRel = f(SAT_RELEASE * this.sr);
    this.rel = [f(relF * A), f(relF * B), f(relF * C), f(relF * D), f(relF * E)];
  }
  division() {
    this.det = fin(this.det, 1);
    const desired = this.det;
    const scaled = f(Math.asin(desired) / PI_2);
    const releasing = scaled > this.gain;
    let diff = scaled === 0 ? (releasing ? -1 : 1) : linToDb(f(this.gain / scaled));
    if (releasing) {
      this.maxAttack = -1;
      diff = fin(diff, -1);
      const x = f(0.25 * f(Math.min(0, Math.max(-12, diff)) + 12));
      const x2 = f(x * x), x3 = f(x2 * x), x4 = f(x2 * x2);
      const [a, b, c, d, e] = this.rel;
      const frames = f(a + b * x + c * x2 + d * x3 + e * x4);
      this.rate = dbToLin(f(5 / frames));
    } else {
      diff = fin(diff, 1);
      if (this.maxAttack === -1 || this.maxAttack < diff) this.maxAttack = diff;
      const eff = Math.max(this.maxAttack, 0.5);
      const x = f(0.25 / eff);
      this.rate = f(1 - f(Math.pow(x, f(1 / this.attackF))));
    }
    this.scaled = scaled;
  }
  process(inputs, outputs, p) {
    const main = inputs[0], key = inputs[1] || [], out = outputs[0];
    const n = out[0].length;
    const l = main[0], r = main[1] || main[0];
    const kl = key[0], kr = key[1] || key[0];
    this.quantum(p.threshold[0], p.knee[0], p.ratio[0], p.attack[0], p.release[0]);
    for (let i = 0; i < n; i++) {
      if (i % 32 === 0) this.division();
      const x0 = l ? l[i] : 0, x1 = r ? r[i] : 0;
      this.pre[0][this.write] = x0;
      this.pre[1][this.write] = x1;
      const input = kl ? Math.max(Math.abs(kl[i]), Math.abs(kr[i])) : 0;
      const shaped = this.saturate(input, this.k);
      const att = input <= 0.0001 ? 1 : f(shaped / input);
      const dbAtt = Math.max(f(-linToDb(att)), 2);
      const satRate = f(dbToLin(f(dbAtt / this.satRel)) - 1);
      const rate = att > this.det ? satRate : 1;
      this.det = f(this.det + f(f(att - this.det) * rate));
      this.det = fin(Math.min(this.det, 1), 1);
      if (this.rate < 1) this.gain = f(this.gain + f(f(this.scaled - this.gain) * this.rate));
      else this.gain = f(Math.min(f(this.gain * this.rate), 1));
      const total = f(this.post * f(Math.sin(PI_2 * this.gain)));
      out[0][i] = f(this.pre[0][this.read] * total);
      if (out[1]) out[1][i] = f(this.pre[1][this.read] * total);
      this.read = (this.read + 1) & MASK;
      this.write = (this.write + 1) & MASK;
      if ((i + 1) % 32 === 0) {
        if (Math.abs(this.det) < MIN_POS) this.det = 0;
        if (Math.abs(this.gain) < MIN_POS) this.gain = 0;
      }
    }
    return true;
  }
}
registerProcessor("${KEY_COMP}", KeyComp);
`;

const loaded = new WeakMap<BaseAudioContext, Promise<boolean>>();
const ready = new WeakSet<BaseAudioContext>();

/** De worklet in een geluidscontext zetten (één keer). Daarna kan `buildEffect` hem gebruiken. */
export function loadKeyComp(ctx: BaseAudioContext): Promise<boolean> {
  let p = loaded.get(ctx);
  if (!p) {
    p = (async () => {
      try {
        if (!ctx.audioWorklet?.addModule) return false;
        // De stemeffecten (voiceFx.ts) gaan in dezelfde module mee.
        const url = URL.createObjectURL(new Blob([SOURCE, VOICE_SOURCE], { type: "text/javascript" }));
        try {
          await ctx.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        ready.add(ctx);
        return true;
      } catch {
        return false;
      }
    })();
    loaded.set(ctx, p);
  }
  return p;
}

/** Of de worklet in deze context klaarstaat. */
export const hasKeyComp = (ctx: BaseAudioContext) => ready.has(ctx);
