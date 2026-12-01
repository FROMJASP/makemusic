// Hoe hoog een golfvorm getekend wordt. Lineair is de amplitude zelf (zoals de
// meeste DAW's standaard doen): een sterk signaal op -12 dBFS vult maar een kwart.
// In dB (zoals de "Power"-weergave van Pro Tools of de log-schaal van REAPER) is
// de hoogte het niveau in decibel boven -48 dBFS, dus ook zachtere stukken zie je goed.

export type WaveScale = "linear" | "db";

/** Onder dit niveau is de golfvorm in dB plat. */
export const WAVE_FLOOR_DB = -48;

/** Piek (0 tot 1, mag boven 1 door region-gain) naar hoogte 0 tot 1. */
export function waveHeight(v: number, scale: WaveScale): number {
  if (!(v > 0)) return 0;
  if (scale === "linear") return Math.min(1, v);
  return Math.max(0, Math.min(1, 1 + (20 * Math.log10(v)) / -WAVE_FLOOR_DB));
}
