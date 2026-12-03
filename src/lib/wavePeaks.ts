// De golfvorm van een stuk take, op de resolutie van het scherm. In de app vraagt
// het scherm hem aan de motor (alleen het stuk in beeld, uit een peaktabel of van
// schijf); anders, of als dat niet lukt, rekent de browser de hele take uit
// (`peaksFor`) en pakt daar het stuk uit.

import type { Take } from "@/db/schema";
import { audioElsewhere } from "./audioElsewhere";
import { peaksFor } from "./comp";
import { enginePeaks } from "./nativePlayback";
import { takeSeconds } from "./regions";

/** Per kanaal `buckets` waarden (grootste uitslag) van seconde `fromSec` tot `toSec` in het bestand. */
export async function rangePeaks(take: Take, fromSec: number, toSec: number, buckets: number): Promise<Float32Array[]> {
  const n = Math.max(1, Math.round(buckets));
  const away = audioElsewhere();
  if (away) return away(take, fromSec, toSec, n);
  const fromEngine = await enginePeaks(take.id, fromSec, toSec, n);
  if (fromEngine) return fromEngine;
  const dur = takeSeconds(take) || 1;
  const lanes = await peaksFor(take.id, Math.max(64, Math.min(12000, Math.round(dur * 60))));
  return lanes.map((lane) => {
    const out = new Float32Array(n);
    const m = lane.length;
    for (let k = 0; k < n; k++) {
      const a = Math.floor(((fromSec + ((toSec - fromSec) * k) / n) / dur) * m);
      const b = Math.max(a + 1, Math.ceil(((fromSec + ((toSec - fromSec) * (k + 1)) / n) / dur) * m));
      let v = 0;
      for (let i = Math.max(0, a); i < Math.min(m, b); i++) v = Math.max(v, lane[i]);
      out[k] = v;
    }
    return out;
  });
}
