// Aftakkingen voor spectrum en analyzer (engine/src/scope.rs, docs/eq.md). Iedereen die meekijkt meldt zich met
// `watchScope`; één lus haalt ~30 keer per seconde voor alle doelen tegelijk de laatste monsters op (hooguit vier
// doelen, één verzoek tegelijk). Alleen in de app; daarbuiten krijgt een kijker niets.

import { engine, hasEngine } from "./engine";
import { trackOrderNow } from "./nativePlayback";

/** De master. Anders een spoor-id. */
export const SCOPE_MASTER = "__master";
/** Monsters per kanaal per keer (een FFT van 8192). */
export const SCOPE_FRAMES = 8192;
const SLOTS = 4;

export interface ScopeFrame {
  sr: number;
  l: Float32Array;
  r: Float32Array;
}

/** `frame` null: er kwam sinds de vorige keer niets bij (stilstand, of het spoor gaf niets). */
type Watcher = { target: string; cb: (frame: ScopeFrame | null) => void };

const watchers = new Set<Watcher>();
const seen = new Map<string, bigint>();
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;
let backoff = 0;

const code = (target: string) => {
  if (target === SCOPE_MASTER) return 1;
  const i = trackOrderNow().indexOf(target);
  return i < 0 ? 0 : 2 + i;
};

async function poll() {
  timer = null;
  if (!watchers.size) return;
  const targets = [...new Set([...watchers].map((w) => w.target))].slice(0, SLOTS);
  if (!busy) {
    busy = true;
    try {
      const buf = await engine.scope(targets.map(code), SCOPE_FRAMES);
      const v = new DataView(buf);
      const sr = v.getUint32(0, true);
      targets.forEach((t, k) => {
        const at = 4 + k * (8 + SCOPE_FRAMES * 8);
        if (at + 8 + SCOPE_FRAMES * 8 > buf.byteLength) return;
        const w = v.getBigUint64(at, true);
        const fresh = seen.get(t) !== w;
        seen.set(t, w);
        const frame = fresh ? { sr, l: new Float32Array(buf.slice(at + 8, at + 8 + SCOPE_FRAMES * 4)), r: new Float32Array(buf.slice(at + 8 + SCOPE_FRAMES * 4, at + 8 + SCOPE_FRAMES * 8)) } : null;
        for (const x of watchers) if (x.target === t) x.cb(frame);
      });
      backoff = 0;
    } catch {
      // Geen motor (nog niet gestart, of een oude app): even wachten.
      backoff = Math.min(2000, backoff + 250);
    } finally {
      busy = false;
    }
  }
  if (watchers.size) timer = setTimeout(poll, 33 + backoff);
}

/** Meekijken met een doel (`SCOPE_MASTER` of een spoor-id). Geeft het afmelden terug. */
export function watchScope(target: string, cb: (frame: ScopeFrame | null) => void): () => void {
  if (!hasEngine()) return () => {};
  const w = { target, cb };
  watchers.add(w);
  if (!timer && !busy) timer = setTimeout(poll, 0);
  return () => {
    watchers.delete(w);
    if (!watchers.size) {
      if (timer) clearTimeout(timer);
      timer = null;
      // De motor hoeft niets meer af te takken.
      void engine.scope([], 0).catch(() => {});
    }
  };
}
