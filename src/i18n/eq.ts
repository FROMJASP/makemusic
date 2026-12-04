// Teksten van het EQ-venster (docs/eq.md, alleen Engels, zie CLAUDE.md).
export const EQ = {
  types: { bell: "Bell", lowShelf: "Low shelf", highShelf: "High shelf", lowCut: "Low cut", highCut: "High cut", notch: "Notch" } as Record<string, string>,
  freq: "Freq",
  gain: "Gain",
  q: "Q",
  slope: "Slope",
  out: "Output",
  band: (n: number) => `Band ${n}`,
  graphTip: "Drag a point. Scroll for Q. Double-click to add or remove a band.",
};
