// Het geluid staat ergens anders (de tablet, docs/tablet.md): dan telt elke take als
// aanwezig en komen golfvormen van de app (remoteLink.ts) in plaats van uit de browser.

import type { Take } from "@/db/schema";

export type PeakSource = (take: Take, fromSec: number, toSec: number, buckets: number) => Promise<Float32Array[]>;

let source: PeakSource | null = null;
export function setAudioElsewhere(f: PeakSource | null) {
  source = f;
}
export const audioElsewhere = () => source;
