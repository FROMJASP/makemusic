// Teksten voor de toonsoort in de piano roll en akkoorden herkennen (alleen Engels, zie CLAUDE.md).
export const KEYTOOLS = {
  keySnap: "Snap to key",
  detect: "Detect chords",
  perBar: "Per bar",
  perBeat: "Per beat",
  detecting: (name: string) => `Detecting chords in ${name}…`,
  none: "No chords found",
  found: (n: number) => `${n} chord${n === 1 ? "" : "s"} detected`,
  overwrite: (n: number) => `Replace ${n} chord${n === 1 ? "" : "s"} in the Chords ruler?`,
  replace: "Replace",
  failed: "Chord detection failed",
  noAudio: "No audio to analyze",
};
