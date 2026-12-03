// Luidheid volgens ITU-R BS.1770-4 / EBU R128 voor een hele opname (de export):
// integrated (poorten -70 LUFS en -10 LU), de hoogste short-term en momentary, en true
// peak (4x overbemonsterd). Dezelfde K-weging en overbemonstering als
// engine/src/loudness.rs (de meter in de motor); hier exact met alle blokken.
// Zelf geschreven, nagerekend met de testsignalen van EBU Tech 3341 in verify:theory.

export interface LoudnessResult {
  /** LUFS; null als er niets boven -70 LUFS klinkt. */
  integrated: number | null;
  shortMax: number | null;
  momentaryMax: number | null;
  /** dBTP; null bij stilte. */
  truePeak: number | null;
}

const TAPS = 16;

type Bq = { b0: number; b1: number; b2: number; a1: number; a2: number };

/** De K-weging voor samplerate `sr`: hoogschap (het hoofd), dan hoogdoorlaat (RLB). */
export function kWeighting(sr: number): [Bq, Bq] {
  let f0 = 1681.974450955533;
  const g = 3.999843853973347;
  let q = 0.7071752369554196;
  let k = Math.tan((Math.PI * f0) / sr);
  const vh = Math.pow(10, g / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  let a0 = 1 + k / q + k * k;
  const shelf = { b0: (vh + (vb * k) / q + k * k) / a0, b1: (2 * (k * k - vh)) / a0, b2: (vh - (vb * k) / q + k * k) / a0, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
  f0 = 38.13547087602444;
  q = 0.5003270373238773;
  k = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + k / q + k * k;
  const hp = { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
  return [shelf, hp];
}

function oversampler(factor: number): Float64Array[] {
  const out: Float64Array[] = [];
  for (let ph = 0; ph < factor; ph++) {
    const h = new Float64Array(TAPS);
    let sum = 0;
    for (let i = 0; i < TAPS; i++) {
      const d = i - TAPS / 2 + ph / factor;
      const sinc = Math.abs(d) < 1e-12 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
      const x = (d + TAPS / 2) / TAPS;
      const w = 0.35875 - 0.48829 * Math.cos(2 * Math.PI * x) + 0.14128 * Math.cos(4 * Math.PI * x) - 0.01168 * Math.cos(6 * Math.PI * x);
      h[i] = sinc * w;
      sum += h[i];
    }
    for (let i = 0; i < TAPS; i++) h[i] /= sum;
    out.push(h);
  }
  return out;
}

export const lufs = (z: number) => -0.691 + 10 * Math.log10(Math.max(z, 1e-30));

/** De true peak van een stuk (lineair, de hoogste van alle kanalen). */
export function truePeak(channels: Float32Array[], sr: number): number {
  const os = oversampler(sr < 96000 ? 4 : sr < 192000 ? 2 : 1);
  let peak = 0;
  // Alleen rond monsters die in de buurt van de top komen (een true peak ligt hooguit een
  // paar dB boven zijn buren): zo blijft een export van een uur snel.
  let sp = 0;
  for (const x of channels) for (let n = 0; n < x.length; n++) sp = Math.max(sp, Math.abs(x[n]));
  const near = sp * 0.5;
  for (const x of channels) {
    for (let n = 0; n < x.length; n++) {
      const c = n - TAPS / 2;
      if (!(Math.abs(x[c] ?? 0) >= near || Math.abs(x[c + 1] ?? 0) >= near)) continue;
      for (const h of os) {
        let y = 0;
        for (let i = 0; i < TAPS; i++) {
          const j = n - i;
          if (j >= 0) y += h[i] * x[j];
        }
        if (Math.abs(y) > peak) peak = Math.abs(y);
      }
    }
  }
  return peak;
}

/** Meet een opname (mono of stereo; mono telt als één kanaal, zoals BS.1770). */
export function measureLoudness(channels: Float32Array[], sr: number): LoudnessResult {
  const n = Math.min(...channels.map((c) => c.length));
  const step = Math.round(sr / 10);
  const steps = Math.floor(n / step);
  // Energie per stap van 100 ms (beide kanalen opgeteld), na de K-weging.
  const e = new Float64Array(steps);
  const [s, h] = kWeighting(sr);
  for (const x of channels) {
    let sx1 = 0, sx2 = 0, sy1 = 0, sy2 = 0, hx1 = 0, hx2 = 0, hy1 = 0, hy2 = 0;
    for (let i = 0; i < steps * step; i++) {
      const v = x[i];
      const y = s.b0 * v + s.b1 * sx1 + s.b2 * sx2 - s.a1 * sy1 - s.a2 * sy2;
      sx2 = sx1; sx1 = v; sy2 = sy1; sy1 = y;
      const z = h.b0 * y + h.b1 * hx1 + h.b2 * hx2 - h.a1 * hy1 - h.a2 * hy2;
      hx2 = hx1; hx1 = y; hy2 = hy1; hy1 = z;
      e[(i / step) | 0] += z * z;
    }
  }
  const win = (k: number, j: number) => {
    let sum = 0;
    for (let i = j - k + 1; i <= j; i++) sum += e[i];
    return sum / (k * step);
  };
  const blocks: number[] = [];
  let mMax = -Infinity, sMax = -Infinity;
  for (let j = 3; j < steps; j++) {
    const z = win(4, j);
    blocks.push(z);
    mMax = Math.max(mMax, lufs(z));
    if (j >= 29) sMax = Math.max(sMax, lufs(win(30, j)));
  }
  const abs = blocks.filter((z) => lufs(z) > -70);
  let integrated: number | null = null;
  if (abs.length) {
    const rel = lufs(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
    const kept = abs.filter((z) => lufs(z) > rel);
    if (kept.length) integrated = lufs(kept.reduce((a, b) => a + b, 0) / kept.length);
  }
  const tp = truePeak(channels, sr);
  return {
    integrated,
    shortMax: Number.isFinite(sMax) ? sMax : null,
    momentaryMax: Number.isFinite(mMax) ? mMax : null,
    truePeak: tp > 0 ? 20 * Math.log10(tp) : null,
  };
}

/** Een luidheidsdoel voor de export: LUFS en een plafond voor true peak (dBTP). */
export interface LoudTarget {
  lufs: number;
  ceiling: number;
}

/** De doelen om uit te kiezen (de laatste is een eigen waarde). */
export const LOUD_PRESETS = [
  { id: "podcast", lufs: -16, ceiling: -1 },
  { id: "broadcast", lufs: -23, ceiling: -1 },
  { id: "streaming", lufs: -14, ceiling: -1 },
] as const;

/**
 * Hoeveel dB erbij of eraf om op het doel te komen, zonder dat de true peak boven het
 * plafond komt (dan minder, en `limited`). Null bij stilte.
 */
export function normalizeGain(m: LoudnessResult, t: LoudTarget): { db: number; limited: boolean } | null {
  if (m.integrated == null) return null;
  const want = t.lufs - m.integrated;
  if (m.truePeak != null && m.truePeak + want > t.ceiling) return { db: t.ceiling - m.truePeak, limited: true };
  return { db: want, limited: false };
}
