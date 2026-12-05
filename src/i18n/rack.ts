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

// Chains als bestand (.omdchain).
export const CHAIN = {
  menu: "Chain",
  title: "CHAIN",
  save: "Save chain…",
  saveAsk: "Name of the chain",
  saveOk: "Save",
  saved: (name: string) => `Chain "${name}" saved`,
  tooBig: "This chain is too big to keep in your list (large plug-in settings). Export it as a file instead.",
  mine: "MY CHAINS",
  replace: "Replace",
  add: "Add",
  rename: "Rename",
  del: "Delete",
  renameAsk: "New name",
  delAsk: (name: string) => `Delete the chain "${name}"? Tracks that use it keep their inserts.`,
  importFile: "Import .omdchain",
  exportFile: "Export .omdchain…",
  importFailed: "This file is not a chain OhMyDAW can read.",
  loaded: (name: string) => `Chain "${name}" loaded`,
  missing: (list: string[]) => `${list.length === 1 ? "1 plug-in is" : `${list.length} plug-ins are`} not on this computer: ${list.join(", ")}. The sound passes through them; their settings are kept.`,
  place: "Chains",
};

// Ontbrekende plug-ins.
export const MISSING = {
  notice: (list: string[]) => `${list.length === 1 ? "1 plug-in is" : `${list.length} plug-ins are`} not on this computer: ${list.join(", ")}. The sound passes through; their settings are kept and they work again once installed.`,
  replaceTitle: "REPLACE WITH",
  ownName: (name: string) => `${name} (OhMyDAW)`,
  slot: (label: string) => `Missing: ${label}`,
};
