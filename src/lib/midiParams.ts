// Waarden van parameters op de 0..1-schaal van een controller, en terug. Volume en sends
// volgen de fadercurve (zoals de fader op het scherm), frequenties een logaritmische schaal.
// Zonder React; nagerekend in scripts/verify-midilearn.ts.

import { dbToFader, faderToDb } from "./mixer";
import type { ParamSpec } from "./effects";
import type { ParamTarget } from "./midiLearn";

export const TEMPO_MIN = 20;
export const TEMPO_MAX = 300;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Een waarde naar 0..1. `spec` is de schuif van een effect (bij key "fx"). */
export function normOf(key: ParamTarget["key"], value: number, spec?: ParamSpec): number {
  switch (key) {
    case "volume":
    case "send":
      return clamp01(dbToFader(value));
    case "pan":
      return clamp01((value + 1) / 2);
    case "tempo":
      return clamp01((value - TEMPO_MIN) / (TEMPO_MAX - TEMPO_MIN));
    case "fx": {
      if (!spec) return 0;
      if (spec.unit === "Hz" && spec.min > 0) return clamp01(Math.log(value / spec.min) / Math.log(spec.max / spec.min));
      return clamp01((value - spec.min) / (spec.max - spec.min));
    }
  }
}

/** Van 0..1 terug naar een waarde, op de stap van de schuif. */
export function valueOf(key: ParamTarget["key"], norm: number, spec?: ParamSpec): number {
  const n = clamp01(norm);
  switch (key) {
    case "volume":
    case "send":
      return faderToDb(n);
    case "pan":
      // Midden van een 7-bit-knop (64/127) is net geen 0: dicht bij het midden telt als midden.
      return Math.abs(n - 0.5) < 0.004 ? 0 : n * 2 - 1;
    case "tempo":
      return Math.round((TEMPO_MIN + n * (TEMPO_MAX - TEMPO_MIN)) * 100) / 100;
    case "fx": {
      if (!spec) return 0;
      const raw = spec.unit === "Hz" && spec.min > 0 ? spec.min * Math.pow(spec.max / spec.min, n) : spec.min + n * (spec.max - spec.min);
      const step = spec.step || 0;
      const v = step ? Math.round(raw / step) * step : raw;
      return Math.min(spec.max, Math.max(spec.min, +v.toFixed(6)));
    }
  }
}
