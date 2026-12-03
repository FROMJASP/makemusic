// Teksten voor stem: luidheid, stemeffecten en de stemketen (alleen Engels, zie CLAUDE.md).
export const VOICE = {
  loudness: "Loudness",
  master: "Master",
  resetMeter: "Reset",
  voiceTitle: "VOICE",
  chain: "Voice chain",
  learn: "Learn noise",
  learnAgain: "Learn again",
  learning: "Listening…",
  learnNone: "No quiet part found. Select a few seconds of silence.",
  learnSel: "From the selection",
  learnAuto: "Quietest part",
  // Export
  exportLoud: "Loudness",
  loudOff: "Off",
  loudPresets: { podcast: "Podcast", broadcast: "Broadcast", streaming: "Streaming" } as Record<string, string>,
  loudCustom: "Custom",
  peakCeiling: "Peak",
  loudDone: (lufs: number, tp: number, limited: boolean) => `${lufs.toFixed(1)} LUFS, ${tp.toFixed(1)} dBTP${limited ? " (peak limit)" : ""}`,
};
