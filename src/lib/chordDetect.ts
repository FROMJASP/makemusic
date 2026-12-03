// Akkoorden herkennen uit geluid (zoals Chord ID in Logic). Zonder React en zonder DOM, zodat het in
// een worker draait (chordDetect.worker.ts) en in scripts/verify-chords.ts nagemeten wordt.
//
// 1. Chroma: het geluid naar ~11 kHz (FIR-laagdoorlaat), FFT van 4096 met Hann, elke bin op een
//    halve toon gelegd met een driehoek van een halve toon breed (constant-Q-achtig: elke halve toon
//    even breed, hoe hoog hij ook ligt), MIDI 36 tot 96, opgeteld per pitch class.
// 2. Per stuk (een maat of een tel) het gemiddelde chroma, vergeleken met sjablonen (majeur, mineur,
//    7, maj7, m7, sus2, sus4, dim) via de cosinus.
// 3. Viterbi over de stukken: liever blijven dan wisselen, en een bonus voor akkoorden die helemaal in
//    de toonsoort van dat stuk liggen. Stil is geen akkoord.
// Een naam die parseChord niet terugleest als hetzelfde akkoord valt weg (leeg), nooit geraden.

import { noteName, parseChord, scaleNoteName, scalePitchClasses, type Key } from "./theory";

export const CHORD_KINDS: { suffix: string; tones: number[] }[] = [
  { suffix: "", tones: [0, 4, 7] },
  { suffix: "m", tones: [0, 3, 7] },
  { suffix: "7", tones: [0, 4, 7, 10] },
  { suffix: "maj7", tones: [0, 4, 7, 11] },
  { suffix: "m7", tones: [0, 3, 7, 10] },
  { suffix: "sus4", tones: [0, 5, 7] },
  { suffix: "sus2", tones: [0, 2, 7] },
  { suffix: "dim", tones: [0, 3, 6] },
];

export interface DetectSegment {
  /** Begin en eind in seconden in `samples`. */
  from: number;
  to: number;
  key: Key;
}

export interface DetectOptions {
  /** Kans om in het volgende stuk hetzelfde akkoord te houden. */
  stay?: number;
  /** Bonus (log) voor een akkoord dat helemaal in de toonsoort ligt. */
  inKey?: number;
  /** Bonus (log) als de grondtoon in de bas het sterkst is. */
  bass?: number;
}

export type ChromaPart = { chroma: number[]; bass: number[]; energy: number };

/**
 * Het zware deel: chroma per stuk. Zelfstandig (geen verwijzing naar iets buiten de functie), want
 * chordWorker.ts zet haar als tekst in een worker; zo bundelt elke build hem hetzelfde.
 */
export function chromaParts(x: Float32Array, srIn: number, segs: { from: number; to: number }[]): ChromaPart[] {
  const FFT = 4096;
  const HOP = 1024;
  const LO = 36;
  const HI = 88;
  /** Boventonen 2 tot 8 in halve tonen boven de grondtoon, en hoeveel ervan weg mag. */
  // Octaven (2, 4, 8) hoeven niet weg: die vallen op dezelfde pitch class. Boventoon 6, 9 en 10 zijn
  // de 3 en 5 van een octaaf (2) of van de 3: die haalt die hogere toon zelf weg, anders dubbel.
  const HARM = [19, 28, 34];
  const HARM_W = [0.8, 0.6, 0.5];
  /** Tot hier (MIDI, B3) telt een toon ook als bas. */
  const BASS_TOP = 60;
  const COMPRESS = 30;
  /** Een frame meer dan 30 dB onder het luidste telt als stil. */
  const QUIET = 1e-3;

  /** Naar ongeveer 11 kHz: gevensterde sinc (Blackman, 63 tikken) en elke `d`-de monster. */
  function decimate(x: Float32Array, sr: number): { y: Float32Array; sr: number } {
    const d = Math.max(1, Math.floor(sr / 11025));
    if (d === 1) return { y: x, sr };
    const taps = 127;
    const h = new Float32Array(taps);
    // Alleen tot ~3,5 kHz is nodig (de hoogste halve toon is E6, 1,3 kHz): ruim onder de nieuwe Nyquist.
    const fc = Math.min(0.45 / d, 3500 / sr);
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const m = i - (taps - 1) / 2;
      const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
      const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
      h[i] = sinc * w;
      sum += h[i];
    }
    for (let i = 0; i < taps; i++) h[i] /= sum;
    const n = Math.floor(x.length / d);
    const y = new Float32Array(n);
    const half = (taps - 1) / 2;
    for (let o = 0; o < n; o++) {
      const c = o * d;
      let acc = 0;
      for (let i = 0; i < taps; i++) {
        const k = c + i - half;
        if (k >= 0 && k < x.length) acc += x[k] * h[i];
      }
      y[o] = acc;
    }
    return { y, sr: sr / d };
  }

  /** FFT op zijn plek (radix 2). */
  function fft(re: Float64Array, im: Float64Array) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wr = Math.cos(ang);
      const wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1;
        let ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k;
          const b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci;
          const ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
          const nr = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = nr;
        }
      }
    }
  }

  /** Chroma per frame (12 getallen) en de energie per frame; frame `i` ligt rond (i * HOP + FFT/2) / sr. */
  function chromagram(x: Float32Array, srIn: number): { chroma: Float32Array[]; bass: Float32Array[]; energy: number[]; times: number[] } {
    const { y, sr } = decimate(x, srIn);
    const win = new Float64Array(FFT);
    for (let i = 0; i < FFT; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT);
    // Per bin: naar welke halve toon en hoe zwaar (driehoek rond het midden van de halve toon).
    const bins: { k: number; note: number; w: number }[] = [];
    for (let k = 1; k < FFT / 2; k++) {
      const f = (k * sr) / FFT;
      const m = 69 + 12 * Math.log2(f / 440);
      const note = Math.round(m);
      if (note < LO || note > HI) continue;
      const w = 1 - 2 * Math.abs(m - note);
      if (w > 0) bins.push({ k, note, w });
    }
    const re = new Float64Array(FFT);
    const im = new Float64Array(FFT);
    const semi = new Float64Array(HI - LO + 1);
    const chroma: Float32Array[] = [];
    const bass: Float32Array[] = [];
    const energy: number[] = [];
    const times: number[] = [];
    for (let at = 0; at + FFT <= Math.max(y.length, FFT); at += HOP) {
      let e = 0;
      for (let i = 0; i < FFT; i++) {
        const v = (y[at + i] ?? 0) * win[i];
        re[i] = v;
        im[i] = 0;
        e += v * v;
      }
      fft(re, im);
      semi.fill(0);
      for (const b of bins) semi[b.note - LO] += b.w * Math.hypot(re[b.k], im[b.k]);
      // Boventonen eruit: van laag naar hoog haalt elke toon een deel van zijn verwachte boventonen
      // weg (de kwint een octaaf hoger is anders de sterkste "noot" van een gitaar). Een echte toon
      // op die plek houdt wat er overblijft.
      for (let n = 0; n < semi.length; n++) {
        const v = semi[n];
        if (v <= 0) continue;
        for (let h = 0; h < HARM.length; h++) {
          const at = n + HARM[h];
          if (at >= semi.length) break;
          semi[at] = Math.max(0, semi[at] - v * HARM_W[h]);
        }
      }
      const c = new Float32Array(12);
      // Verhoudingen in plaats van niveaus (log), zodat een grondtoon in drie octaven de rest niet wegdrukt.
      let top = 0;
      for (let n = 0; n < semi.length; n++) top = Math.max(top, semi[n]);
      if (top > 0) for (let n = 0; n < semi.length; n++) semi[n] = Math.log1p((COMPRESS * semi[n]) / top);
      const bs = new Float32Array(12);
      for (let n = 0; n < semi.length; n++) {
        // Hoog telt minder: daar zitten vooral boventonen van lagere snaren.
        const note = n + LO;
        const w = note <= 64 ? 1 : Math.max(0.25, 1 - (note - 64) / 32);
        c[note % 12] = Math.max(c[note % 12], w * semi[n]);
      }
      // De bas: de laagste duidelijke toon (minstens 60% van de sterkste, na de log) onder C4.
      for (let n = 0; n + LO < BASS_TOP; n++) {
        if (top > 0 && semi[n] >= 0.4 * Math.log1p(COMPRESS)) {
          bs[(n + LO) % 12] = 1;
          break;
        }
      }
      chroma.push(c);
      bass.push(bs);
      energy.push(e / FFT);
      times.push((at + FFT / 2) / sr);
      if (at + FFT >= y.length) break;
    }
    return { chroma, bass, energy, times };
  }

  /** Gemiddeld chroma en energie per stuk. */
  function segmentChroma(g: { chroma: Float32Array[]; bass: Float32Array[]; energy: number[]; times: number[] }, segs: { from: number; to: number }[]) {
    let loudest = 0;
    for (const v of g.energy) loudest = Math.max(loudest, v);
    return segs.map((s) => {
      const c = new Array(12).fill(0);
      const b = new Array(12).fill(0);
      let quiet = 0;
      let e = 0;
      let n = 0;
      g.times.forEach((t, i) => {
        if (t < s.from || t >= s.to) return;
        for (let p = 0; p < 12; p++) {
          c[p] += g.chroma[i][p];
          b[p] += g.bass[i][p];
        }
        e += g.energy[i];
        if (g.energy[i] <= loudest * QUIET) quiet++;
        n++;
      });
      if (!n && g.times.length) {
        // Korter dan een frame: het frame het dichtst bij het midden.
        const mid = (s.from + s.to) / 2;
        let best = 0;
        g.times.forEach((t, i) => {
          if (Math.abs(t - mid) < Math.abs(g.times[best] - mid)) best = i;
        });
        for (let p = 0; p < 12; p++) {
          c[p] = g.chroma[best][p];
          b[p] = g.bass[best][p];
        }
        e = g.energy[best];
        n = 1;
      }
      // Stil: het grootste deel van de frames meer dan 30 dB onder het luidste (randen lopen uit door het venster).
      const silent = !n || quiet / n > 0.5 || loudest <= 1e-12;
      return { chroma: c.map((v) => v / Math.max(1, n)), bass: b.map((v) => v / Math.max(1, n)), energy: silent ? 0 : e / Math.max(1, n) };
    });
  }

  return segmentChroma(chromagram(x, srIn), segs);
}

interface State {
  root: number;
  kind: number;
  /** Genormaliseerd sjabloon. */
  t: number[];
  tones: number[];
}

const STATES: State[] = [];
for (let root = 0; root < 12; root++) {
  CHORD_KINDS.forEach((k, kind) => {
    const t = new Array(12).fill(0);
    for (const i of k.tones) t[(root + i) % 12] = 1;
    const norm = Math.sqrt(k.tones.length);
    STATES.push({ root, kind, t: t.map((v) => v / norm), tones: k.tones.map((i) => (root + i) % 12) });
  });
}

/** De naam van een akkoord in een toonsoort, of "" als parseChord hem niet als ditzelfde akkoord terugleest. */
export function chordName(root: number, kind: number, key: Key): string {
  const k = CHORD_KINDS[kind];
  const name = (scaleNoteName(root, key) ?? noteName(root, key)) + k.suffix;
  const back = parseChord(name);
  if (!back || back.root !== root) return "";
  const want = [...k.tones].sort((a, b) => a - b).join();
  return [...back.intervals].map((i) => i % 12).sort((a, b) => a - b).join() === want ? name : "";
}

const BETA = 40;

/** Akkoorden per stuk (een naam of "" voor geen akkoord). */
export function detectChords(samples: Float32Array, sr: number, segs: DetectSegment[], opts: DetectOptions = {}): string[] {
  if (!segs.length) return [];
  return decode(chromaParts(samples, sr, segs), segs.map((s) => s.key), opts);
}

/** Viterbi over de stukken. Exporteerd voor de metingen. */
export function decode(parts: { chroma: number[]; bass?: number[]; energy: number }[], keys: Key[], opts: DetectOptions = {}): string[] {
  const bassW = opts.bass ?? 1.2;
  const stay = opts.stay ?? 0.6;
  const bonus = opts.inKey ?? 1.2;
  const S = STATES.length + 1; // laatste is "geen akkoord"
  const N = parts.length;
  const loud = Math.max(...parts.map((p) => p.energy), 0);
  // Emissie (log): cosinus maal BETA, plus de toonsoortbonus; stil kiest "geen akkoord".
  const em = parts.map((p, i) => {
    const out = new Float64Array(S);
    const silent = p.energy <= 0 || p.energy <= loud * 1e-4;
    const norm = Math.hypot(...p.chroma) || 1;
    const scale = new Set(scalePitchClasses(keys[i]));
    const bmax = p.bass ? Math.max(...p.bass) : 0;
    for (let j = 0; j < STATES.length; j++) {
      if (silent) {
        out[j] = -BETA;
        continue;
      }
      const st = STATES[j];
      let cos = 0;
      for (let q = 0; q < 12; q++) cos += (p.chroma[q] / norm) * st.t[q];
      // Een vierklank moet het iets beter doen dan zijn drieklank (boventonen geven altijd wat extra).
      const extra = st.tones.length > 3 ? 0.05 : 0;
      // De grondtoon in de bas (sus2 tegen sus4, Am7 tegen C6): een kleine bonus.
      const root = bmax > 0 ? bassW * (p.bass![st.root] / bmax) : 0;
      out[j] = BETA * (cos - extra) + (st.tones.every((t) => scale.has(t)) ? bonus : 0) + root;
    }
    out[S - 1] = silent ? 0 : BETA * 0.45;
    return out;
  });
  const lStay = Math.log(stay);
  const lMove = Math.log((1 - stay) / (S - 1));
  let prev = em[0].slice();
  const back: Int32Array[] = [];
  for (let i = 1; i < N; i++) {
    let best = 0;
    for (let j = 1; j < S; j++) if (prev[j] > prev[best]) best = j;
    const cur = new Float64Array(S);
    const from = new Int32Array(S);
    for (let j = 0; j < S; j++) {
      const a = prev[j] + lStay;
      const b = prev[best] + lMove;
      if (a >= b) {
        cur[j] = a + em[i][j];
        from[j] = j;
      } else {
        cur[j] = b + em[i][j];
        from[j] = best;
      }
    }
    back.push(from);
    prev = cur;
  }
  let j = 0;
  for (let k = 1; k < S; k++) if (prev[k] > prev[j]) j = k;
  const path = new Array<number>(N);
  path[N - 1] = j;
  for (let i = N - 1; i > 0; i--) {
    j = back[i - 1][j];
    path[i - 1] = j;
  }
  return path.map((st, i) => (st === S - 1 ? "" : chordName(STATES[st].root, STATES[st].kind, keys[i])));
}
