// Teksten voor elastische regions en transponeren (docs/stretch.md; alleen Engels, zie CLAUDE.md).
export const STRETCH = {
  title: "ELASTIC",
  elastic: "Follow tempo",
  takeTempo: (bpm: number) => `Conform to take tempo (${Math.round(bpm * 100) / 100})`,
  mode: "Algorithm",
  poly: "Polyphonic",
  rhythmic: "Rhythmic",
  transpose: "Transpose",
  transposeMore: "Transpose…",
  transposeAsk: "Semitones (e.g. 3, -1.5 or 25c)",
  resetPitch: "Original pitch",
};

/** "+3", "-1.25", "+25c" en "3 st 25 ct" naar halve tonen; null als het geen getal is. */
export function parseSemitones(text: string): number | null {
  const t = text.trim().toLowerCase().replace(",", ".");
  const both = t.match(/^([+-]?\d+(?:\.\d+)?)\s*(?:st|semi(?:tones?)?)\s*([+-]?\d+(?:\.\d+)?)\s*(?:c|ct|cents?)$/);
  if (both) {
    const st = Number(both[1]);
    const ct = Number(both[2]);
    return st + (st < 0 || both[1].startsWith("-") ? -Math.abs(ct) : ct) / 100;
  }
  const cents = t.match(/^([+-]?\d+(?:\.\d+)?)\s*(?:c|ct|cents?)$/);
  if (cents) return Number(cents[1]) / 100;
  const semis = t.match(/^([+-]?\d+(?:\.\d+)?)\s*(?:st|semi(?:tones?)?)?$/);
  return semis ? Number(semis[1]) : null;
}

/** Hoe een transpositie op een region staat: +3, -1.25. */
export function pitchLabel(semitones: number): string {
  const v = Math.round(semitones * 100) / 100;
  return `${v > 0 ? "+" : v < 0 ? "-" : ""}${Math.abs(v)}`;
}

/** De naam van een region met wat hij doet: ↔ voor elastisch, de transpositie erachter. */
export function regionName(name: string, r: { elastic?: unknown; pitch?: number; fx?: { chain?: unknown[] } }): string {
  const tags = [r.elastic ? "↔" : "", r.pitch ? pitchLabel(r.pitch) : "", r.fx?.chain?.length ? "FX" : ""].filter(Boolean).join(" ");
  return tags ? `${name}  ${tags}` : name;
}
