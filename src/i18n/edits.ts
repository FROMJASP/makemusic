// Teksten voor sporen vastzetten, de lijst om ongedaan te maken en samen hernoemen
// (alleen Engels, zie CLAUDE.md).
export const ED = {
  pin: "Pin to top",
  pinSide: "Pin",
  unpin: "Unpin",
  pinned: "Pinned",
  pinMany: (n: number) => `Pin ${n} tracks`,
  history: "Undo History",
  historyOpen: "Opened",
  renameMany: (n: number, what: "tracks" | "clips") => `Rename ${n} ${what}…`,
  renameTitle: (n: number, what: "tracks" | "clips") => `Rename ${n} ${what}`,
  number: "Number",
  replace: "Replace",
  name: "Name",
  startAt: "Start at",
  find: "Find",
  replaceWith: "Replace with",
  matchCase: "Match case",
  rename: "Rename",
  cancel: "Cancel",
  close: "Close",
};
