// Teksten voor de MIDI-effecten (stap 6b van docs/pianoroll.md; alleen Engels, zie CLAUDE.md).
import type { MidiFxType } from "@/lib/midiFx";

export const MFX = {
  title: "MIDI effects",
  menu: "MIDI effects…",
  close: "Close",
  add: "Add",
  bake: "Freeze to notes",
  baked: "MIDI effects frozen to notes",
  on: "On or off",
  up: "Move up",
  down: "Move down",
  remove: "Remove",
  names: { arp: "Arpeggiator", chord: "Chord", scale: "Scale", velocity: "Velocity", echo: "Note echo", random: "Randomizer" } as Record<MidiFxType, string>,
  short: { arp: "Arp", chord: "Chord", scale: "Scale", velocity: "Vel", echo: "Echo", random: "Random" } as Record<MidiFxType, string>,
  params: {
    rate: "Rate", pattern: "Pattern", octaves: "Octaves", gate: "Gate", shape: "Shape", dir: "Snap", scale: "Scale",
    offset: "Offset", random: "Random", time: "Time", repeats: "Repeats", decay: "Decay", pitch: "Pitch", chance: "Chance",
    range: "Range", inKey: "Mode",
  } as Record<string, string>,
};
