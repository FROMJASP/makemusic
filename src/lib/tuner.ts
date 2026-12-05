// Het stemapparaat (5-12-2026, Jasper: "het moet echt veel beter werken"): toonhoogte vinden, de noot noemen en de
// getallen rustig houden. Puur rekenwerk zonder browser, zodat scripts/verify-tuner.ts het met gemaakte tonen narekent.
//
// Toonhoogte: YIN (de Cheveigné en Kawahara, 2002) in twee stappen. Eerst grof op een samplerate rond 12 kHz (vier keer
// minder monsters bij 48 kHz, dus snel genoeg voor elke 50 ms, ook met een venster dat twee perioden van een lage B van
// een 5-snarige bas bevat), dan precies op de volle samplerate rond de gevonden periode. YIN neemt het eerste dal onder
// de drempel: de kortste periode die zich echt herhaalt, dus geen octaaf te laag bij een zwakke grondtoon.

export interface Tone {
  freq: number;
  /** 0 tot 1: hoe duidelijk de periode is (1 min het dal van YIN). */
  clarity: number;
  /** RMS van het venster. */
  level: number;
}

/** Onder dit niveau (RMS, ongeveer -50 dBFS) rekent het stemapparaat niet. */
export const GATE = 0.003;
/** Laagste en hoogste toon: A0 (27,5 Hz) min een beetje tot boven de hoge E op de 24e fret. */
export const MIN_HZ = 25;
export const MAX_HZ = 1500;
const THRESHOLD = 0.15;
const COARSE_SR = 12000;

export function detectTone(input: Float32Array, sampleRate: number, minHz = MIN_HZ, maxHz = MAX_HZ): Tone | null {
  const n = input.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += input[i];
  mean /= n;
  let sq = 0;
  for (let i = 0; i < n; i++) sq += (input[i] - mean) ** 2;
  const level = Math.sqrt(sq / n);
  if (!(level >= GATE)) return null;

  // Grof: elke k monsters gemiddeld (ook een eenvoudige laagdoorlaat).
  const k = Math.max(1, Math.floor(sampleRate / COARSE_SR));
  const m = Math.floor(n / k);
  const dec = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    let s = 0;
    for (let j = 0; j < k; j++) s += input[i * k + j];
    dec[i] = s / k - mean;
  }
  const dsr = sampleRate / k;
  const tauMin = Math.max(2, Math.floor(dsr / maxHz));
  const tauMax = Math.min(Math.ceil(dsr / minHz), Math.floor(m / 2));
  if (tauMax <= tauMin + 2) return null;
  const w = m - tauMax;
  const cmnd = new Float64Array(tauMax + 2).fill(1);
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let d = 0;
    for (let j = 0; j < w; j++) {
      const x = dec[j] - dec[j + tau];
      d += x * x;
    }
    running += d;
    cmnd[tau] = running > 0 ? (d * tau) / running : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < THRESHOLD) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (cmnd[t] < cmnd[best]) best = t;
    if (cmnd[best] > 0.35) return null;
    tau = best;
  }
  const clarity = Math.max(0, Math.min(1, 1 - cmnd[tau]));

  // Precies: op de volle samplerate rond k * tau, het diepste punt van het verschil en een parabool erdoor.
  const lo = Math.max(1, (tau - 1) * k - 1);
  const hi = (tau + 1) * k + 1;
  const W = n - hi - 1;
  if (W < hi) return { freq: dsr / tau, clarity, level };
  const diff = (t: number) => {
    let d = 0;
    for (let j = 0; j < W; j++) {
      const x = input[j] - input[j + t];
      d += x * x;
    }
    return d;
  };
  let bt = lo;
  let bd = Infinity;
  const ds = new Map<number, number>();
  for (let t = lo; t <= hi; t++) {
    const d = diff(t);
    ds.set(t, d);
    if (d < bd) [bd, bt] = [d, t];
  }
  let period = bt;
  if (bt > lo && bt < hi) {
    const a = ds.get(bt - 1)!;
    const c = ds.get(bt + 1)!;
    const den = a - 2 * bd + c;
    if (den > 0) period = bt + (a - c) / (2 * den);
  }
  // Een hoge toon met een zwakke grondtoon: op de grove samplerate valt de periode tussen twee monsters en kan het
  // eerste dal te ondiep zijn, zodat YIN twee of drie perioden pakt. Herhaalt het geluid zich ook na een half of een
  // derde daarvan, dan is dat de toon.
  const norm = (t: number) => {
    let e = 0;
    for (let j = 0; j < W; j++) e += input[j] * input[j] + input[j + t] * input[j + t];
    return e > 0 ? diff(t) / e : 1;
  };
  const whole = norm(Math.round(period));
  for (const div of [3, 2]) {
    const c = period / div;
    if (c < sampleRate / maxHz) continue;
    let bt2 = Math.round(c);
    let bd2 = Infinity;
    for (let t = Math.floor(c) - 1; t <= Math.ceil(c) + 1; t++) {
      const d = diff(t);
      if (d < bd2) [bd2, bt2] = [d, t];
    }
    if (norm(bt2) < Math.max(0.02, whole * 3)) {
      const a = diff(bt2 - 1);
      const c2 = diff(bt2 + 1);
      const den = a - 2 * bd2 + c2;
      return { freq: sampleRate / (den > 0 ? bt2 + (a - c2) / (2 * den) : bt2), clarity, level };
    }
  }
  return { freq: sampleRate / period, clarity, level };
}

const SHARP = ["C", "C", "D", "D", "E", "F", "F", "G", "G", "A", "A", "B"];
const FLAT = ["C", "D", "D", "E", "E", "F", "G", "G", "A", "A", "B", "B"];
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];

export interface NoteName {
  midi: number;
  letter: string;
  /** "♯", "♭" of leeg. */
  acc: string;
  octave: number;
}

export function noteName(midi: number, flats = false): NoteName {
  const pc = ((midi % 12) + 12) % 12;
  return { midi, letter: (flats ? FLAT : SHARP)[pc], acc: BLACK[pc] ? (flats ? "♭" : "♯") : "", octave: Math.floor(midi / 12) - 1 };
}

/** Toonhoogte in cent boven C-1 (midi 0 = 0 cent), met A4 op `ref` Hz. */
export function absCents(freq: number, ref = 440): number {
  return 6900 + 1200 * Math.log2(freq / ref);
}

export function freqOf(midi: number, ref = 440): number {
  return ref * 2 ** ((midi - 69) / 12);
}

/** Binnen zoveel cent is een toon gestemd (groen). */
export const IN_TUNE = 2;
/** Zo lang blijft de laatste noot staan als het geluid wegvalt (ms). */
export const HOLD_MS = 700;

export interface Reading {
  midi: number;
  /** -50 tot 50. */
  cents: number;
  freq: number;
  inTune: boolean;
  /** Geen nieuw geluid meer: de laatste meting blijft even staan. */
  held: boolean;
}

/**
 * Houdt de weergave rustig: een losse meting een octaaf ernaast telt niet, een andere noot pas na twee metingen
 * die het eens zijn, de cent glijden (behalve bij een nieuwe noot), en bij stilte blijft de laatste even staan.
 */
export class ToneTracker {
  private s: number | null = null;
  private midi: number | null = null;
  private recent: number[] = [];
  private away = 0;
  private octaveOff = 0;
  private lastAt = -Infinity;
  private lastFreq = 0;

  constructor(private ref = 440) {}

  setRef(ref: number) {
    if (ref === this.ref) return;
    this.ref = ref;
    this.reset();
  }

  reset() {
    this.s = null;
    this.midi = null;
    this.recent = [];
    this.away = 0;
    this.octaveOff = 0;
  }

  feed(tone: Tone | null, now: number): Reading | null {
    if (!tone || tone.clarity < 0.75) return this.hold(now);
    const v = absCents(tone.freq, this.ref);
    // Een losse meting een of twee octaven ernaast (boventoon of uitsterven): overslaan, tenzij het blijft.
    if (this.s !== null) {
      const off = Math.abs(v - this.s);
      const octave = [1200, 2400, 1900].some((o) => Math.abs(off - o) < 60);
      if (octave && ++this.octaveOff < 3) return this.out(now, false);
      if (!octave) this.octaveOff = 0;
      else this.reset();
    }
    this.lastAt = now;
    this.lastFreq = tone.freq;
    this.recent.push(v);
    if (this.recent.length > 3) this.recent.shift();
    const med = [...this.recent].sort((a, b) => a - b)[this.recent.length >> 1];
    // Een sprong van meer dan een halve toon die twee van de drie laatste metingen delen (de mediaan): meteen daarheen.
    const jump = this.s === null || Math.abs(med - this.s) > 50;
    if (jump) this.s = med;
    else this.s! += 0.35 * (med - this.s!);
    const near = Math.round(this.s! / 100);
    if (this.midi === null || jump) {
      this.midi = near;
      this.away = 0;
    }
    else if (near !== this.midi && Math.abs(this.s! - this.midi * 100) > 60) {
      if (++this.away >= 2) {
        this.midi = near;
        this.away = 0;
        this.s = med;
        this.recent = [med];
      }
    } else if (near === this.midi) this.away = 0;
    return this.out(now, false);
  }

  private hold(now: number): Reading | null {
    if (this.s === null || now - this.lastAt > HOLD_MS) {
      if (this.s !== null && now - this.lastAt > HOLD_MS) this.reset();
      return null;
    }
    return this.out(now, true);
  }

  private out(_now: number, held: boolean): Reading | null {
    if (this.s === null || this.midi === null) return null;
    const cents = Math.max(-50, Math.min(50, this.s - this.midi * 100));
    return { midi: this.midi, cents, freq: this.lastFreq, inTune: Math.abs(cents) <= IN_TUNE, held };
  }
}
