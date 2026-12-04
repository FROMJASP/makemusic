// Tempo uit audio (docs/tempodetect.md). Alleen Engels, zoals de rest van de app.
export const TD = {
  menu: "Detect tempo",
  adapt: "Set tempo",
  follow: "Follow",
  found: (bpm: number, bars: number) => `${bpm.toFixed(1)} BPM, ${bars} bars`,
  none: "No clear beat found in this region",
};
