// Het rack, chains en ontbrekende plug-ins (docs/rack.md). Alleen Engels, zoals de rest van de app.
export const RACK = {
  title: "Chain",
  direction: "Direction",
  horizontal: "Side by side",
  vertical: "Stacked",
  pin: "Keep this track (do not follow the selection)",
  unpin: "Follow the selected track",
  drag: "Drag to reorder",
  window: "Window",
  replace: "Replace…",
  missing: (what: string) => `Missing: ${what}`,
  missingHint: "Not on this computer. The sound passes through; the settings are kept.",
  empty: "No inserts. Add one with +.",
  // Workspace: hoe inserts en de mixer opengaan.
  opening: "Opening",
  insertWindow: "Insert opens its own window",
  insertRack: "Insert opens the chain",
  mixerView: "Mix in this window",
  mixerWindow: "Mix in its own window",
};
