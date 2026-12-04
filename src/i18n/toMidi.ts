// Teksten van audio naar MIDI (docs/sampler.md, stap 3). Alleen Engels, zo kort mogelijk.
export const TOMIDI = {
  row: "To MIDI",
  melody: "Melody",
  drums: "Drums",
  chords: "Chords",
  names: { melody: "Melody", drums: "Drums", chords: "Chords" } as Record<string, string>,
  working: (what: string) => `Converting to MIDI (${what})…`,
  none: "No notes found",
  needsApp: "Melody and Drums to MIDI need the app",
  failed: "Could not convert to MIDI",
  done: (n: number) => `${n} notes on a new track`,
};
