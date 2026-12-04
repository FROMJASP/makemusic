// Rekenwerk van de analyzer (docs/analyzer.md), zonder React: de controles (`scripts/verify-eq.ts`) en het venster
// (`AnalyzerWindow.tsx`) gebruiken dezelfde regels. De monsters komen uit de motor (`watchScope`), de FFT en de
// correlatie uit `spectrum.ts`.

/** Een punt van de goniometer in een vlak van -1 tot 1: x het zijsignaal (R - L) / 2, y het midden (L + R) / 2. Mono
 * (L = R) staat recht omhoog tot y = 1, alleen links schuin linksboven op (-0,5, 0,5), alleen rechts rechtsboven,
 * tegengesteld plat op de x-as. */
export function gonioPoint(l: number, r: number): [number, number] {
  return [(r - l) / 2, (l + r) / 2];
}

/** Valtijd van het spectrum in dB per seconde (omhoog gaat meteen). */
export const SPECTRUM_FALL = 24;
/** Hoe lang een piek blijft staan en hoe snel hij daarna zakt. */
export const PEAK_HOLD_S = 1.5;
export const PEAK_FALL = 12;
/** Tijdconstante van de correlatie- en breedtemeter in seconden. */
export const METER_TAU = 0.3;

/** Ballistiek per punt: stijgt meteen naar `next`, zakt hooguit `fall` dB per seconde. Schrijft in `cur`. */
export function fallTo(cur: Float64Array, next: ArrayLike<number>, dt: number, fall = SPECTRUM_FALL): Float64Array {
  const step = fall * dt;
  for (let i = 0; i < cur.length; i++) cur[i] = next[i] >= cur[i] ? next[i] : Math.max(next[i], cur[i] - step);
  return cur;
}

/** Piekhouder per punt: een hogere waarde zet de piek en begint de wachttijd opnieuw; na `hold` seconden zakt hij
 * `fall` dB per seconde, nooit onder wat er nu is. `age` telt per punt de seconden sinds de piek. */
export function holdPeaks(peak: Float64Array, age: Float64Array, now: ArrayLike<number>, dt: number, hold = PEAK_HOLD_S, fall = PEAK_FALL) {
  for (let i = 0; i < peak.length; i++) {
    if (now[i] >= peak[i]) {
      peak[i] = now[i];
      age[i] = 0;
      continue;
    }
    const before = age[i];
    age[i] += dt;
    // Alleen de tijd na de wachttijd telt voor het zakken.
    const falling = Math.max(0, age[i] - Math.max(before, hold));
    if (falling > 0) peak[i] = Math.max(now[i], peak[i] - fall * falling);
  }
}

/** Een meter met een tijdconstante: na `tau` seconden is 63% van de stap gezet. */
export const smooth = (cur: number, next: number, dt: number, tau = METER_TAU) => cur + (next - cur) * (1 - Math.exp(-dt / tau));
