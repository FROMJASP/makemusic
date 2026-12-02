// Varispeed, zoals een bandrecorder: een opname sneller of trager afspelen,
// en dan klinkt hij ook hoger of lager. Dit is de resampler van de tape-stand.
//
// Een gevensterde sinc (Kaiser), dezelfde als in de motor (engine/src/varispeed.rs),
// zodat de export, de stems en de app precies hetzelfde klinken. Bij sneller
// afspelen wordt het filter smaller (minder hoog dan de helft van de samplerate
// na het versnellen), anders vouwt de bovenkant terug als vervorming.
//
// De vorm van het filter is voor elke snelheid dezelfde, alleen uitgerekt: één
// tabel, `HALF` doorgangen door nul aan elke kant, met de tabel lineair tussen
// de punten gelezen. Geen browser, geen React: het rekenwerk staat ook in
// scripts/verify-theory.ts.

/** Doorgangen door nul aan elke kant bij normale snelheid of trager. */
export const HALF = 16;
/** Hoe ver onder de helft van de samplerate het filter afsnijdt. */
export const CUTOFF = 0.94;
/** Kaiser-venster: hoe steil (8,6 geeft ongeveer -90 dB buiten de doorlaat). */
export const BETA = 8.6;
/** Punten in de tabel over het hele venster. */
export const TABLE = 8192;

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const q = (x * x) / 4;
  for (let k = 1; k < 64; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < sum * 1e-17) break;
  }
  return sum;
}

let table: Float64Array | null = null;

/** De vorm van het filter over het venster: v van 0 (midden) tot 1 (rand). */
export function kernelTable(): Float64Array {
  if (table) return table;
  const t = new Float64Array(TABLE + 2);
  const i0b = besselI0(BETA);
  for (let j = 0; j <= TABLE + 1; j++) {
    const v = Math.min(1, j / TABLE);
    const x = CUTOFF * HALF * v;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const w = besselI0(BETA * Math.sqrt(Math.max(0, 1 - v * v))) / i0b;
    t[j] = v >= 1 ? 0 : sinc * w;
  }
  table = t;
  return t;
}

/** Het filter voor een snelheid: hoe breed (in monsters van het bestand) en hoe hoog. */
export function kernelFor(rate: number): { width: number; taps: number; fc: number } {
  // Tussen een kwart en vier keer, net als de motor.
  const scale = Math.min(1, 1 / Math.max(0.25, Math.min(4, rate)));
  const width = HALF / scale;
  return { width, taps: Math.ceil(width), fc: CUTOFF * scale };
}

/**
 * Uit `channels` (het bestand) `frames` monsters maken, het eerste op plek `p0`
 * in het bestand (mag een breuk zijn) en daarna elke `rate` monsters verder.
 * Buiten het bestand is het stil.
 */
export function resample(channels: Float32Array[], p0: number, rate: number, frames: number): Float32Array[] {
  const t = kernelTable();
  const { width, taps, fc } = kernelFor(rate);
  const len = channels[0]?.length ?? 0;
  const out = channels.map(() => new Float32Array(Math.max(0, frames)));
  const w = new Float64Array(2 * taps);
  const toTable = TABLE / width;
  for (let n = 0; n < frames; n++) {
    const p = p0 + n * rate;
    const i0 = Math.floor(p);
    const first = i0 - taps + 1;
    // De gewichten voor dit monster, één keer voor alle kanalen.
    for (let k = 0; k < 2 * taps; k++) {
      const d = Math.abs(p - (first + k)) * toTable;
      const j = Math.floor(d);
      w[k] = j >= TABLE ? 0 : fc * (t[j] + (t[j + 1] - t[j]) * (d - j));
    }
    const lo = Math.max(0, -first);
    const hi = Math.min(2 * taps, len - first);
    for (let c = 0; c < channels.length; c++) {
      const src = channels[c];
      let acc = 0;
      for (let k = lo; k < hi; k++) acc += src[first + k] * w[k];
      out[c][n] = acc;
    }
  }
  return out;
}
