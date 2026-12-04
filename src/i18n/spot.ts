// Spot en nudge (stap 4 van docs/regions-ux.md). Alleen Engels, zoals de rest van de app.
export const SPOT = {
  start: "Start",
  end: "End",
  length: "Length",
  offset: "Offset",
  gain: "Gain",
  pitch: "Pitch",
  nudge: "Nudge",
  many: (n: number) => `${n} selected`,
  views: { bars: "Bars", time: "Time", tc: "TC" },
  viewTitle: { bars: "Bars and beats", time: "Minutes and seconds", tc: "Timecode" },
};
