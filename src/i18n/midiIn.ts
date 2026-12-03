// Teksten voor MIDI-invoer, opnemen en .mid-bestanden (alleen Engels, zie CLAUDE.md).
export const MIDI_IN = {
  input: "MIDI IN",
  all: "All inputs",
  none: "No MIDI inputs",
  ports: "MIDI inputs",
  portsNone: "No MIDI inputs found. Connect a keyboard; it shows up here by itself.",
  noNotes: "No notes recorded",
  importMid: "Import MIDI file...",
  exportMid: "Export as .mid",
  importFailed: "Could not read this MIDI file",
  imported: (n: number) => `${n} MIDI ${n === 1 ? "block" : "blocks"} imported`,
};
