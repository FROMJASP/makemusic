// Presets voor effecten (presets.ts, docs/presets.md). Alleen Engels, zoals de rest van de app.
export const PRESETS = {
  title: "Presets",
  none: "Presets",
  builtIn: "BUILT-IN",
  mine: "MY PRESETS",
  save: "Save preset…",
  saveAsk: "Name",
  saveOk: "Save",
  rename: (n: string) => `Rename “${n}”…`,
  renameAsk: "Name",
  renameOk: "Rename",
  del: (n: string) => `Delete “${n}”`,
  delAsk: (n: string) => `Delete the preset “${n}”? It goes on every computer where you are signed in.`,
  delOk: "Delete",
};
