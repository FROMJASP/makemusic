// Versies van het project (docs/versions.md). Alleen Engels.
export const VER = {
  menu: "Versions…",
  title: "Versions",
  now: "Now",
  restore: "Restore",
  close: "Close",
  tracks: (t: number, r: number) => `${t} ${t === 1 ? "track" : "tracks"} · ${r} ${r === 1 ? "region" : "regions"}`,
  restored: (label: string) => `Restored the version of ${label}. Undo goes back.`,
  failed: "Could not read this version",
};
