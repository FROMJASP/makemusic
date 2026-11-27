// Toonhoogte uit een stukje geluid, met het YIN-algoritme (de Cheveigné en
// Kawahara, 2002). Een snaar geeft niet alleen zijn grondtoon maar ook een rij
// boventonen, vaak sterker dan de grondtoon zelf. Simpele methodes kiezen dan
// het octaaf erboven; YIN zoekt de kortste periode die zich echt herhaalt.
//
// Puur rekenwerk zonder browser, zodat het met nagemaakte signalen getest kan
// worden (scripts/verify-theory.ts).

export interface PitchResult {
  freq: number;
  /** 0 tot 1: hoe zeker. Onder de 0,85 laten we een meting liggen. */
  clarity: number;
}

const THRESHOLD = 0.12;

export function detectPitch(
  input: Float32Array,
  sampleRate: number,
  minHz = 60,
  maxHz = 1400,
): PitchResult | null {
  // Heel lage tonen (bas): eerst halveren. Middelen van twee monsters is ook
  // meteen een laagdoorlaat, dus er vouwt niets terug. Scheelt vier keer rekenen.
  let buf = input;
  let sr = sampleRate;
  if (minHz < 50) {
    const half = new Float32Array(input.length >> 1);
    for (let i = 0; i < half.length; i++) half[i] = (input[2 * i] + input[2 * i + 1]) / 2;
    buf = half;
    sr = sampleRate / 2;
  }

  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.004) return null;

  const tauMin = Math.max(2, Math.floor(sr / maxHz));
  const tauMax = Math.min(Math.floor(sr / minHz), Math.floor(buf.length / 2));
  const w = buf.length - tauMax;
  if (tauMax <= tauMin) return null;

  // Verschilfunctie en de cumulatief genormaliseerde variant daarvan.
  const d = new Float32Array(tauMax + 1);
  for (let tau = tauMin; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < w; j++) {
      const diff = buf[j] - buf[j + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }
  // Voor de normalisatie hebben we ook de kleine tau's nodig.
  let running = 0;
  for (let tau = 1; tau < tauMin; tau++) {
    let sum = 0;
    for (let j = 0; j < w; j++) {
      const diff = buf[j] - buf[j + tau];
      sum += diff * diff;
    }
    running += sum;
  }
  const cmnd = new Float32Array(tauMax + 1).fill(1);
  for (let tau = tauMin; tau <= tauMax; tau++) {
    running += d[tau];
    cmnd[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }

  // Eerste dal onder de drempel; daarna nog afdalen tot de bodem van dat dal.
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < THRESHOLD) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    // Geen helder dal: het diepste punt, maar alleen als het nog redelijk is.
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (cmnd[t] < cmnd[best]) best = t;
    if (cmnd[best] > 0.3) return null;
    tau = best;
  }

  // Parabool door drie punten voor een tau tussen twee monsters in.
  let refined = tau;
  if (tau > tauMin && tau < tauMax) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const denom = a - 2 * b + c;
    if (denom !== 0) refined = tau + (a - c) / (2 * denom);
  }

  return { freq: sr / refined, clarity: Math.max(0, Math.min(1, 1 - cmnd[tau])) };
}
