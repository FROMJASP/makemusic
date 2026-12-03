// De aanslagen (transiënten) van een take, voor audio kwantiseren (docs/quantize.md). De motor
// zoekt ze één keer per take en bewaart ze naast het bestand (engine/src/transients.rs); hier
// alleen ophalen en onthouden. Null in de browser of bij een app die het nog niet kan.

import { engine, hasEngine } from "./engine";
import { ensureEngine, syncTakes } from "./nativePlayback";

/** Per aanslag de seconde in het bestand en de sterkte (0 tot 1, de hardste van de take is 1). */
export interface Transients {
  t: Float64Array;
  s: Float32Array;
}

const known = new Map<string, Transients>();
const asking = new Map<string, Promise<Transients | null>>();
const listeners = new Set<() => void>();

/** Wat er al is (voor tekenen: nooit wachten). */
export function knownTransients(takeId: string): Transients | null {
  return known.get(takeId) ?? null;
}

/** Iemand wil weten wanneer er nieuwe aanslagen binnen zijn (het canvas tekent opnieuw). */
export function onTransients(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function parse(buf: ArrayBuffer): Transients {
  const n = Math.floor(buf.byteLength / 12);
  const v = new DataView(buf);
  const t = new Float64Array(n);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    t[i] = v.getFloat64(i * 12, true);
    s[i] = v.getFloat32(i * 12 + 8, true);
  }
  return { t, s };
}

/** De aanslagen van een take; de eerste keer laadt de motor zo nodig de take. */
export function transientsOf(takeId: string): Promise<Transients | null> {
  const have = known.get(takeId);
  if (have) return Promise.resolve(have);
  let p = asking.get(takeId);
  if (p) return p;
  p = (async () => {
    if (!hasEngine()) return null;
    try {
      const info = await ensureEngine();
      let buf: ArrayBuffer;
      try {
        buf = await engine.takeTransients(takeId);
      } catch (e) {
        // Een app zonder het commando: niets. Anders had de motor de take nog niet.
        if (/not found|unknown/i.test(String(e))) return null;
        await syncTakes([takeId], info.sampleRate);
        buf = await engine.takeTransients(takeId);
      }
      const out = parse(buf);
      known.set(takeId, out);
      listeners.forEach((fn) => fn());
      return out;
    } catch {
      return null;
    }
  })().finally(() => asking.delete(takeId));
  asking.set(takeId, p);
  return p;
}

// ---------------------------------------------------------------- tonen

let view: { on: boolean; sensitivity: number } = { on: false, sensitivity: 70 };

/** Of de streepjes bij de aanslagen te zien zijn (Edit-venster), en met welke gevoeligheid. */
export function transientView(): { on: boolean; sensitivity: number } {
  return view;
}

export function setTransientView(on: boolean, sensitivity = view.sensitivity) {
  if (view.on === on && view.sensitivity === sensitivity) return;
  view = { on, sensitivity };
  listeners.forEach((fn) => fn());
}
