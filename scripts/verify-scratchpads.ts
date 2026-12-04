// Controles voor Scratch Pads (docs/scratchpads.md). Draait in `pnpm verify:theory`. Met de hand.

import { activePad, copyToPad, createPad, deletePad, duplicatePad, nextPadName, padList, renamePad, SONG, switchPad } from "../src/lib/scratchPads";
import type { SongData } from "../src/lib/song";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const R = (id: string, start: number) => ({ id, takeId: "t", start, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 });
const song = (): SongData => ({
  key: { tonic: "C", mode: "major" } as SongData["key"],
  sections: [{ id: "a", name: "Verse", bars: [{ chord: "C" }, { chord: "G" }] }],
  tracks: [{ id: "t", name: "T", channel: 0, armed: false }, { id: "u", name: "U", channel: 1, armed: false }],
  regions: { t: [R("r1", 0), R("r2", 1)] },
  midiClips: { u: [{ id: "m1", start: 1, bars: 1 }] as never },
});
const ids = ["t", "u"];
let n = 0;
const id = () => `n${++n}`;

const d = song();
check("lijst zonder pads", padList(d), [{ id: SONG, name: "Song" }]);
createPad(d, "p1", nextPadName(d));
check("nieuwe pad", padList(d).map((p) => p.name), ["Song", "Pad 1"]);
check("volgende naam", nextPadName(d), "Pad 2");
// Naar de pad: leeg, één deel van 8 maten, elk spoor een lege lijst; de song bewaard.
check("wisselen", switchPad(d, "p1", ids), true);
check("pad actief", activePad(d), "p1");
check("pad leeg", [d.regions, Object.keys(d.midiClips ?? {}).length, d.sections.map((s) => s.bars.length)], [{ t: [], u: [] }, 0, [8]]);
check("song bewaard", d.pads!.find((p) => p.id === SONG)!.regions.t.map((r) => r.id), ["r1", "r2"]);
check("tabs blijven", padList(d).map((p) => p.name), ["Song", "Pad 1"]);
// In de pad iets zetten en terug: de song is ongeschonden, de pad bewaard.
d.regions!.t.push(R("x", 3));
switchPad(d, SONG, ids);
check("terug in de song", [activePad(d), d.regions!.t.map((r) => r.id), d.sections[0].name], [SONG, ["r1", "r2"], "Verse"]);
check("pad bewaard", d.pads!.find((p) => p.id === "p1")!.regions.t.map((r) => r.id), ["x"]);
check("naar dezelfde: niets", switchPad(d, SONG, ids), false);
// Kopiëren naar de pad: r2 (maat 1-2) en het MIDI-blok, nieuwe id's; de pad groeit niet (8 maten is genoeg).
check("kopie naar pad", copyToPad(d, ["r:t:r2", "c:u:m1"], "p1", id, (x) => x.start + 1), 2);
const p1 = d.pads!.find((p) => p.id === "p1")!;
check("kopie: region", p1.regions.t.map((r) => [r.id, r.start]), [["n1", 1], ["x", 3]]);
check("kopie: MIDI-blok", (p1.midiClips.u ?? []).map((c) => [c.id, c.start]), [["n2", 1]]);
// Ver weg kopiëren laat de plek groeien.
d.regions!.t.push(R("far", 11));
copyToPad(d, ["r:t:far"], "p1", id, (x) => x.start + 1);
check("pad groeit", d.pads!.find((p) => p.id === "p1")!.sections[0].bars.length, 12);
// Hernoemen, dupliceren, weghalen.
renamePad(d, "p1", "Idee");
duplicatePad(d, "p1", "p2", "Idee 2", id);
check("hernoemd en gedupliceerd", padList(d).map((p) => p.name), ["Song", "Idee", "Idee 2"]);
check("kopie nieuwe id's", d.pads!.find((p) => p.id === "p2")!.regions.t.every((r) => r.id.startsWith("n")), true);
switchPad(d, "p2", ids);
check("getoonde pad niet weg", deletePad(d, "p2"), false);
check("song niet weg", deletePad(d, SONG), false);
check("andere pad weg", deletePad(d, "p1"), true);
check("na weghalen", padList(d).map((p) => p.name), ["Song", "Idee 2"]);
// Hernoemen van de getoonde pad.
renamePad(d, "p2", "B");
check("getoonde hernoemd", padList(d).map((p) => p.name), ["Song", "B"]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (Scratch Pads).`);
  process.exit(1);
}
console.log("Scratch Pads: alle controles kloppen.");
