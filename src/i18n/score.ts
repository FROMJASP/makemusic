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
  tab: "Tab",
  tabOff: "Off",
  tabWith: "With notation",
  tabOnly: "Tab only",
  tuning: "Tuning",
  capo: "Capo",
  tabHint: "Type a number to set the fret. Alt+Shift+arrow moves the note to another string.",
  hint: "Click to add a note. Drag to move. 2 to 7 set the length, . a dot, arrows move, Alt+arrow a half step.",
};
