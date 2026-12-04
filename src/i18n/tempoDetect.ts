// Tempo uit audio (docs/tempodetect.md). Alleen Engels, zoals de rest van de app.
export const TD = {
  menu: "Detect tempo",
  adapt: "Set tempo",
  follow: "Follow",
  found: (bpm: number, bars: number, perBar: number | null = null) => `${bpm.toFixed(1)} BPM, ${bars} bars${perBar ? ` in ${perBar}/4` : ""}`,
  none: "No clear beat found in this region",
};
