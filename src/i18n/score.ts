// Teksten van de notatie (ScoreEditor.tsx). Alleen Engels.

export const SC = {
  score: "Score",
  roll: "Piano roll",
  staff: "Staff",
  staffs: { auto: "Auto", treble: "Treble", bass: "Bass", grand: "Piano", guitar: "Guitar", bassGuitar: "Bass guitar" } as Record<string, string>,
  display: "Display quantize",
  triplets: "Triplets",
  clean: "Clean lengths",
  spellAs: (name: string) => `Spell as ${name}`,
  defaultSpelling: "Default spelling",
  remove: "Delete",
  hint: "Click to add a note. Drag to move. 2 to 7 set the length, . a dot, arrows move, Alt+arrow a half step.",
};
