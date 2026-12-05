// Teksten voor Capture (src/lib/capture.ts): de tijdselectie als clip in de Clips (alleen Engels).
export const CAP = {
  title: "Capture",
  ask: "Name of the new clip",
  askMany: (n: number) => `Name of the ${n} new clips`,
  needSel: "Select a time range or a region on an audio track to capture",
  nothing: "No audio in the selection to capture",
  done: (n: number) => (n === 1 ? "Captured 1 clip in Clips" : `Captured ${n} clips in Clips`),
  remove: "Remove from Clips",
  tag: "Captured",
};
