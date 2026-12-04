// Scratch Pads (docs/scratchpads.md). Alleen Engels, zoals de rest van de app.
export const PADS = {
  newPad: "New scratch pad",
  rename: "Rename…",
  renameAsk: "Pad name",
  duplicate: "Duplicate",
  remove: "Delete pad",
  removeAsk: (name: string) => `Delete ${name}? Its regions and clips go; the audio stays in the project.`,
  copyTo: (name: string) => `Copy to ${name}`,
  copied: (n: number, name: string) => `${n} copied to ${name}`,
  hint: "Song and scratch pads: click to switch, right-click for more",
};
