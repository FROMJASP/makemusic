// Command palette (docs/palette.md): zoeken en ordenen tegen waarden die met de hand zijn uitgeschreven.
// npx tsx scripts/verify-palette.ts
import { COMMANDS, TEMPLATES, conflictOf } from "../src/lib/hotkeys";
import { itemScore, rankItems, remember, wordScore, type PaletteItem } from "../src/lib/palette";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

// Eén woord.
check("begin van de tekst", wordScore("new", "New mono track"), 100);
check("begin van een later woord", wordScore("track", "New mono track"), 80);
check("midden in een woord", wordScore("ono", "New mono track"), 50);
check("hoofdletters en accenten tellen niet", wordScore("éd", "Edit window"), 100);
// "nwtr" in "new mono track": n, w (overslaan e: 1), t (overslaan " mono ": 6), r (0) = 7 overgeslagen, 20 - 7 = 13.
check("letters in volgorde", wordScore("nwtr", "New mono track"), 13);
check("niet in volgorde", wordScore("rtn", "New mono track"), null);
// "pl" zit in "play" (begin); "ply" alleen als letters: p, l, (overslaan a: 1), y = 19.
check("ply in Play", wordScore("ply", "Play / stop"), 19);

// Meer woorden: elk moet passen. "mono new" = 80 + 100.
const item = (id: string, name: string, group = "Tracks", keys = ""): PaletteItem => ({ id, name, group, keys });
const mono = item("newMono", "New mono track");
check("twee woorden", itemScore("mono new", mono), 180);
check("een woord past niet", itemScore("mono drum", mono), null);
// De groep telt half: "track" in "Tracks" is 100, dus 50; in de naam 80, dat wint.
check("naam wint van de groep", itemScore("track", item("freezeTrack", "Freeze track")), 80);
check("alleen in de groep", itemScore("transport", item("loop", "Loop", "Transport")), 50);
check("precies de naam", itemScore("loop", item("loop", "Loop", "Transport")), 1100);

// Ordenen.
const items = [item("play", "Play / stop", "Transport"), item("loop", "Loop", "Transport"), item("newMono", "New mono track"), item("newStereo", "New stereo track"), item("zoomIn", "Zoom in", "Edit")];
check("leeg: eerst recent, dan de rest", rankItems("", items, ["zoomIn", "loop"]).map((x) => x.id), ["zoomIn", "loop", "play", "newMono", "newStereo"]);
check("zoeken: beste eerst", rankItems("new", items, []).map((x) => x.id), ["newMono", "newStereo"]);
check("gelijk: recent wint", rankItems("new", items, ["newStereo"]).map((x) => x.id), ["newStereo", "newMono"]);
// "st": Play / stop (begin van "stop": 80), New stereo track (begin van "stereo": 80), Transport-groep (letters s, t met 3 overgeslagen: 17, half is 8).
check("zoeken over naam en groep", rankItems("st", items, []).map((x) => x.id), ["play", "newStereo", "loop"]);
check("niets", rankItems("xyz", items, []).length, 0);

// Laatst gebruikt.
check("vooraan, geen dubbele", remember(["a", "b", "c"], "b"), ["b", "a", "c"]);
check("hooguit acht", remember(["1", "2", "3", "4", "5", "6", "7", "8"], "9"), ["9", "1", "2", "3", "4", "5", "6", "7"]);

// Het commando en zijn toetsen: Mod+Shift+P in OhMyDAW, ? (Shift+/) in REAPER, zonder botsing.
check("commando bestaat", COMMANDS.some((c) => c.id === "commandPalette"), true);
check("OhMyDAW: Mod+Shift+P", TEMPLATES.makemusic.bindings.commandPalette, ["Mod+Shift+P"]);
check("REAPER: Shift+/", TEMPLATES.reaper.bindings.commandPalette, ["Shift+/"]);
for (const t of ["makemusic", "reaper"] as const) {
  const { commandPalette, ...rest } = TEMPLATES[t].bindings;
  check(`${t}: toets vrij`, conflictOf(rest, commandPalette![0]), null);
}

console.log(failures ? `${failures} FOUT` : "Command palette: alle controles kloppen.");
process.exit(failures ? 1 : 0);
