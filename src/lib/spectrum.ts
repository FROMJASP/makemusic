// Spectrum uit monsters (docs/eq.md): FFT met een Hann-venster, genormaliseerd zodat een sinus op volle sterkte 0 dB
// is, en een kromme op een logaritmische frequentie-as met een gladmaking per deel van een octaaf. Zonder React, zodat
// de controles (`scripts/verify-eq.ts`) en het scherm dezelfde rekensom gebruiken.

const twiddles = new Map<number, { cos: Float64Array; sin: Float64Array; rev: Uint32Array; win: Float64Array; norm: number }>();

function plan(n: number) {
  let p = twiddles.get(n);
  if (p) return p;
  const bits = Math.round(Math.log2(n));
  if (1 << bits !== n) throw new Error(`FFT: ${n} is geen macht van 2`);
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = -Math.sin((2 * Math.PI * i) / n);
  }
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const win = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    sum += win[i];
  }
  // Een sinus met amplitude 1 geeft |X[k]| = som(venster) / 2: daarmee delen geeft 1, dus 0 dB.
  p = { cos, sin, rev, win, norm: 2 / sum };
  twiddles.set(n, p);
  return p;
}

/** Het vermogen per bin (|X|² genormaliseerd: een sinus van amplitude 1 geeft 1) van `x` (lengte een macht van 2). */
export function powerSpectrum(x: ArrayLike<number>): Float64Array {
  const n = x.length;
  const { cos, sin, rev, win, norm } = plan(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[rev[i]] = x[i] * win[i];
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step];
        const s = sin[k * step];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  const out = new Float64Array(n / 2 + 1);
  for (let k = 0; k <= n / 2; k++) out[k] = (re[k] * re[k] + im[k] * im[k]) * norm * norm;
  return out;
}

/** dB van een vermogen, met een vloer. */
export const powDb = (p: number, floor = -140) => (p > 0 ? Math.max(floor, 10 * Math.log10(p)) : floor);

/**
 * Een kromme op `points` frequenties van `from` tot `to` Hz (logaritmisch), elk het gemiddelde vermogen van de bins
 * binnen `smooth` octaaf eromheen (zonder bin erin: de dichtstbijzijnde). In dB.
 */
export function logCurve(power: Float64Array, sr: number, points: number, from = 20, to = 20000, smooth = 1 / 6): Float64Array {
  const bins = power.length - 1;
  const hzPerBin = sr / 2 / bins;
  const out = new Float64Array(points);
  for (let i = 0; i < points; i++) {
    const f = from * (to / from) ** (i / Math.max(1, points - 1));
    const lo = Math.max(0, Math.ceil((f * 2 ** (-smooth / 2)) / hzPerBin));
    const hi = Math.min(bins, Math.floor((f * 2 ** (smooth / 2)) / hzPerBin));
    let p = 0;
    if (hi >= lo) {
      for (let k = lo; k <= hi; k++) p += power[k];
      p /= hi - lo + 1;
    } else p = power[Math.min(bins, Math.round(f / hzPerBin))];
    out[i] = powDb(p);
  }
  return out;
}

/** Het vermogen van links en rechts samen (|L|² + |R|²): een spoor in het midden met de pan-wet van de mixer is dan zijn eigen niveau. */
export function stereoPower(l: ArrayLike<number>, r: ArrayLike<number>): Float64Array {
  const a = powerSpectrum(l);
  const b = powerSpectrum(r);
  for (let k = 0; k < a.length; k++) a[k] += b[k];
  return a;
}

/** Correlatie van links en rechts: 1 mono, 0 los van elkaar, -1 tegengesteld; stilte telt als 1. */
export function correlation(l: ArrayLike<number>, r: ArrayLike<number>): number {
  let lr = 0;
  let ll = 0;
  let rr = 0;
  for (let i = 0; i < l.length; i++) {
    lr += l[i] * r[i];
    ll += l[i] * l[i];
    rr += r[i] * r[i];
  }
  return ll > 1e-12 && rr > 1e-12 ? lr / Math.sqrt(ll * rr) : 1;
}

/** Hoe breed: het deel van het vermogen dat in het zijsignaal zit, S² / (M² + S²) met M = (L + R) / 2 en S = (L - R) / 2.
 * 0 mono, 0,5 los van elkaar (of alleen links), 1 tegengesteld; stilte telt als 0. */
export function stereoWidth(l: ArrayLike<number>, r: ArrayLike<number>): number {
  let mm = 0;
  let ss = 0;
  for (let i = 0; i < l.length; i++) {
    const m = (l[i] + r[i]) / 2;
    const s = (l[i] - r[i]) / 2;
    mm += m * m;
    ss += s * s;
  }
  return mm + ss > 1e-12 ? ss / (mm + ss) : 0;
}
