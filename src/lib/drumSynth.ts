// De drumklanken van makemusic, in JavaScript uitgerekend zoals de snaarklank
// (pluckSynth.ts): geen samples van anderen, dus geen licenties, en elke klank
// is na te rekenen. Ruis komt uit een vaste reeks, zodat een klank elke keer
// precies hetzelfde is. Elke klank wordt één keer per samplerate gemaakt.

export type DrumSound = "kick" | "snare" | "clap" | "hatClosed" | "hatOpen" | "tomLow" | "tomHigh" | "crash";

export const DRUM_SOUNDS: DrumSound[] = ["kick", "snare", "clap", "hatClosed", "hatOpen", "tomLow", "tomHigh", "crash"];

/** Een vaste reeks ruis (mulberry32), tussen -1 en 1. */
function noise(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** Een biquad-filter (RBJ), in place over een buffer. */
function biquad(x: Float32Array, sr: number, type: "hp" | "bp" | "lp", f: number, q = 0.707) {
  const w = (2 * Math.PI * f) / sr;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (type === "hp") [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else if (type === "lp") [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else [b0, b1, b2] = [alpha, 0, -alpha];
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
}

function normalize(x: Float32Array, peak = 0.9) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
}

/** Een toon die snel van `f0` naar `f1` zakt: de basis van kick en toms. */
function sweep(sr: number, seconds: number, f0: number, f1: number, speed: number, decay: number) {
  const n = Math.round(sr * seconds);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = f1 + (f0 - f1) * Math.exp(-t * speed);
    phase += (2 * Math.PI * f) / sr;
    out[i] = Math.sin(phase) * Math.exp(-t * decay);
  }
  return out;
}

function noiseBurst(sr: number, seconds: number, decay: number, seed: number) {
  const n = Math.round(sr * seconds);
  const out = new Float32Array(n);
  const r = noise(seed);
  for (let i = 0; i < n; i++) out[i] = r() * Math.exp(-(i / sr) * decay);
  return out;
}

const RENDER: Record<DrumSound, (sr: number) => Float32Array> = {
  // Kick: een toon van 150 naar 45 Hz met een tikje erbovenop.
  kick: (sr) => {
    const body = sweep(sr, 0.5, 150, 45, 30, 7);
    const tick = noiseBurst(sr, 0.01, 400, 11);
    biquad(tick, sr, "hp", 2000);
    for (let i = 0; i < tick.length; i++) body[i] += tick[i] * 0.35;
    return body;
  },
  // Snare: een vel op 185 Hz en een helder ruisbed van de snaren.
  snare: (sr) => {
    const out = sweep(sr, 0.35, 230, 185, 40, 22);
    const wires = noiseBurst(sr, 0.35, 14, 23);
    biquad(wires, sr, "hp", 1200);
    for (let i = 0; i < out.length; i++) out[i] = out[i] * 0.55 + wires[i] * 0.8;
    return out;
  },
  // Clap: vier korte klappen vlak na elkaar en een nagalm, rond 1,2 kHz.
  clap: (sr) => {
    const n = Math.round(sr * 0.4);
    const out = new Float32Array(n);
    const r = noise(37);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let env = Math.exp(-t * 12) * 0.5;
      for (const at of [0, 0.011, 0.022, 0.034]) if (t >= at) env = Math.max(env, Math.exp(-(t - at) * 180));
      out[i] = r() * env;
    }
    biquad(out, sr, "bp", 1200, 0.9);
    return out;
  },
  // Gesloten hi-hat: kort, alleen het hoge.
  hatClosed: (sr) => {
    const out = noiseBurst(sr, 0.12, 45, 41);
    biquad(out, sr, "hp", 7000);
    return out;
  },
  // Open hi-hat: hetzelfde, maar hij zingt na.
  hatOpen: (sr) => {
    const out = noiseBurst(sr, 0.7, 6, 43);
    biquad(out, sr, "hp", 6500);
    return out;
  },
  tomLow: (sr) => sweep(sr, 0.6, 130, 85, 18, 8),
  tomHigh: (sr) => sweep(sr, 0.5, 210, 155, 18, 9),
  // Crash: ruis en zes metalige blokgolven, die lang uitklinken.
  crash: (sr) => {
    const n = Math.round(sr * 2.2);
    const out = noiseBurst(sr, 2.2, 2.2, 53);
    biquad(out, sr, "hp", 5000);
    const ratios = [2, 3, 4.16, 5.43, 6.79, 8.21];
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let metal = 0;
      for (const k of ratios) metal += Math.sign(Math.sin(2 * Math.PI * 330 * k * t));
      out[i] += (metal / ratios.length) * 0.25 * Math.exp(-t * 3);
    }
    return out;
  },
};

const cache = new Map<string, Float32Array>();

/** De klank als monsters, op deze samplerate, genormaliseerd tot een piek van 0,9. */
export function renderDrum(sound: DrumSound, sampleRate: number): Float32Array {
  const key = `${sound}:${sampleRate}`;
  let out = cache.get(key);
  if (!out) {
    out = RENDER[sound](sampleRate);
    normalize(out);
    cache.set(key, out);
  }
  return out;
}
