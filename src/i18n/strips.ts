// Strook-presets (stripPreset.ts, docs/strippresets.md). Alleen Engels, zoals de rest van de app.
export const SP = {
  title: "STRIP PRESET",
  save: "Save strip as preset…",
  saveAsk: "Name for this channel strip (inserts, sends, fader and pan)",
  saved: (name: string) => `Strip preset "${name}" saved`,
  tooBig: "This strip is too large to save as a preset",
  apply: "Strip preset",
  remove: "Delete a strip preset…",
  removeAsk: (name: string) => `Delete the strip preset "${name}"?`,
  removeOk: "Delete",
};
