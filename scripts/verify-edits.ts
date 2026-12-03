// Controles voor Undo History (src/lib/undoHistory.ts), sporen vastzetten
// (src/lib/trackPin.ts) en samen hernoemen (src/lib/batchRename.ts). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { describeChange, historyRows, jump, newHistory, remember, step } from "../src/lib/undoHistory";
import { pinFirst, pinOffsets, togglePins } from "../src/lib/trackPin";
import { commonBase, renameAll } from "../src/lib/batchRename";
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

// ---------------------------------------------------------------- namen afleiden
const base: SongData = {
  key: { tonic: "C", mode: "major" },
  bpm: 100,
  sections: [{ id: "a", name: "Verse", lyrics: "", bars: [{ chord: "C" }, { chord: "F" }] }],
  tracks: [
    { id: "g", name: "Guitar", channel: 0, armed: false },
    { id: "v", name: "Vox", channel: 1, armed: false },
  ],
  regions: { g: [{ id: "r1", takeId: "t1", start: 0, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 }] },
};
const edit = (fn: (d: SongData) => void) => {
  const d = structuredClone(base);
  fn(d);
  return d;
};
check("naam: fader", describeChange(base, edit((d) => void (d.tracks![0].volumeDb = -3))), "Fader Guitar");
check("naam: pan", describeChange(base, edit((d) => void (d.tracks![1].pan = 0.5))), "Pan Vox");
check("naam: spoor erbij", describeChange(base, edit((d) => void d.tracks!.push({ id: "b", name: "Bass", channel: 2, armed: false }))), "Add track");
check("naam: spoor eraf", describeChange(base, edit((d) => void d.tracks!.pop())), "Delete track");
check("naam: sporen verplaatst", describeChange(base, edit((d) => void d.tracks!.reverse())), "Move track");
check("naam: twee hernoemd", describeChange(base, edit((d) => d.tracks!.forEach((t, i) => (t.name = `X ${i}`)))), "Rename tracks");
check("naam: region verplaatst", describeChange(base, edit((d) => void (d.regions!.g[0].start = 1))), "Move region");
check("naam: region bijgesneden", describeChange(base, edit((d) => void (d.regions!.g[0].length = 1))), "Trim region");
check("naam: fade", describeChange(base, edit((d) => void (d.regions!.g[0].fadeIn = 0.1))), "Fade");
check("naam: region weg", describeChange(base, edit((d) => void (d.regions!.g = []))), "Delete region");
check("naam: knippen", describeChange(base, edit((d) => void (d.regions!.g = [{ ...d.regions!.g[0], length: 1 }, { ...d.regions!.g[0], id: "r2", start: 1, offset: 1, length: 1 }]))), "Split");
check("naam: tempo", describeChange(base, edit((d) => void (d.bpm = 120))), "Tempo");
check("naam: akkoord", describeChange(base, edit((d) => void (d.sections[0].bars[1].chord = "G"))), "Chords");
check("naam: master", describeChange(base, edit((d) => void (d.mix = { masterDb: -2 }))), "Fader Master");
check("naam: clips hernoemd", describeChange(base, edit((d) => void (d.clipNames = { t1: "A", t2: "B" }))), "Rename clips");
check("naam: alleen de studiostand telt niet", describeChange(base, edit((d) => void (d.studio = { zoom: 9 }))), "Edit");

// ---------------------------------------------------------------- geschiedenis
{
  const s0 = base;
  const s1 = edit((d) => void (d.bpm = 110));
  const s2 = edit((d) => void (d.tracks![0].volumeDb = -6));
  const s3 = edit((d) => void d.tracks!.push({ id: "b", name: "Bass", channel: 2, armed: false }));
  const h = newHistory();
  remember(h, s0, undefined, 1000);
  remember(h, s1, undefined, 2000);
  remember(h, s2, "Add bass", 3000);
  check("geschiedenis: drie stappen", h.past.length, 3);
  // s3 is nu. Rijen: tempo, fader, "Add bass" (gegeven naam wint).
  check("geschiedenis: rijen", historyRows(h, s3), [
    { label: "Tempo", done: true },
    { label: "Fader Guitar", done: true },
    { label: "Add bass", done: true },
  ]);
  // Naar stap 1 (na de tempowijziging): twee terug.
  const at1 = jump(h, s3, 1);
  check("geschiedenis: sprong terug geeft s1", at1 === s1, true);
  check("geschiedenis: na sprong", historyRows(h, at1!), [
    { label: "Tempo", done: true },
    { label: "Fader Guitar", done: false },
    { label: "Add bass", done: false },
  ]);
  // Weer vooruit naar het eind.
  const at3 = jump(h, at1!, 3);
  check("geschiedenis: sprong vooruit geeft s3", at3 === s3, true);
  check("geschiedenis: niets te doen", jump(h, at3!, 3), null);
  // Naar het begin en één stap vooruit.
  const at0 = jump(h, at3!, 0);
  check("geschiedenis: begin is s0", at0 === s0, true);
  check("geschiedenis: redo", step(h, at0!, false) === s1, true);
  // Een nieuwe wijziging gooit de toekomst weg.
  remember(h, s1, undefined, 10000);
  check("geschiedenis: toekomst weg", h.future.length, 0);
  check("geschiedenis: na nieuwe wijziging", h.past.length, 2);
}
{
  // Samenvoegen: binnen 600 ms zonder naam één stap, met een andere naam twee.
  const h = newHistory();
  remember(h, base, undefined, 1000);
  remember(h, base, undefined, 1300);
  check("samenvoegen: snel achter elkaar", h.past.length, 1);
  remember(h, base, "Rename tracks", 1500);
  check("samenvoegen: andere naam is een nieuwe stap", h.past.length, 2);
  remember(h, base, "Rename tracks", 1700);
  check("samenvoegen: zelfde naam snel erna", h.past.length, 2);
  remember(h, base, "Rename tracks", 2400);
  check("samenvoegen: zelfde naam later", h.past.length, 3);
}

// ---------------------------------------------------------------- vastzetten
check("pin: aan", togglePins([], ["a"]), ["a"]);
check("pin: erbij", togglePins(["a"], ["b"]), ["a", "b"]);
check("pin: allemaal vast, dan los", togglePins(["a", "b", "c"], ["a", "c"]), ["b"]);
check("pin: een deel vast, dan allemaal vast", togglePins(["a"], ["a", "b"]), ["a", "b"]);
{
  const rows = [
    { tr: { id: "a" }, depth: 0 },
    { tr: { id: "g" }, depth: 0 },
    { tr: { id: "m1", group: "g" }, depth: 1 },
    { tr: { id: "m2", group: "g" }, depth: 1 },
    { tr: { id: "b" }, depth: 0 },
  ];
  const ids = (r: { rows: { tr: { id: string }; depth: number }[]; count: number }) => [r.rows.map((x) => `${x.tr.id}${x.depth}`).join(" "), r.count];
  check("pin: niets vast", ids(pinFirst(rows, [])), ["a0 g0 m11 m21 b0", 0]);
  check("pin: een spoor vooraan", ids(pinFirst(rows, ["b"])), ["b0 a0 g0 m11 m21", 1]);
  check("pin: een groep met leden", ids(pinFirst(rows, ["g"])), ["g0 m11 m21 a0 b0", 3]);
  check("pin: een lid los vooraan, zonder inspringen", ids(pinFirst(rows, ["m2"])), ["m20 a0 g0 m11 b0", 1]);
  check("pin: volgorde van het scherm", ids(pinFirst(rows, ["b", "a"])), ["a0 b0 g0 m11 m21", 2]);
  check("pin: weggegooid spoor telt niet", ids(pinFirst(rows, ["weg"])), ["a0 g0 m11 m21 b0", 0]);
}
check("pin: plekken", pinOffsets([46, 80, 34]), [0, 46, 126]);

// ---------------------------------------------------------------- samen hernoemen
check("hernoemen: nummer", renameAll(["a", "b", "c"], { kind: "number", base: "Vox", start: 1 }), ["Vox 1", "Vox 2", "Vox 3"]);
check("hernoemen: vanaf 5", renameAll(["a", "b"], { kind: "number", base: " Gtr ", start: 5 }), ["Gtr 5", "Gtr 6"]);
check("hernoemen: zonder naam alleen het nummer", renameAll(["a", "b"], { kind: "number", base: "", start: 1 }), ["1", "2"]);
check("hernoemen: vervangen", renameAll(["Vox L", "Vox R", "Bass"], { kind: "replace", find: "Vox", with: "Lead", matchCase: true }), ["Lead L", "Lead R", "Bass"]);
check("hernoemen: hoofdletters tellen niet", renameAll(["vox", "VOX 2"], { kind: "replace", find: "Vox", with: "Bg", matchCase: false }), ["Bg", "Bg 2"]);
check("hernoemen: hoofdletters tellen wel", renameAll(["vox", "Vox"], { kind: "replace", find: "Vox", with: "Bg", matchCase: true }), ["vox", "Bg"]);
check("hernoemen: tekens zijn geen regex", renameAll(["a.b", "axb"], { kind: "replace", find: ".", with: "-", matchCase: true }), ["a-b", "axb"]);
check("hernoemen: $ in vervanging letterlijk", renameAll(["x"], { kind: "replace", find: "x", with: "$&$1", matchCase: true }), ["$&$1"]);
check("hernoemen: leeg wordt niet leeg", renameAll(["Vox"], { kind: "replace", find: "Vox", with: "", matchCase: true }), ["Vox"]);
check("hernoemen: ingekort", renameAll(["a"], { kind: "number", base: "x".repeat(50), start: 1 }, 40), ["x".repeat(40)]);
check("hernoemen: lege zoekterm doet niets", renameAll(["a"], { kind: "replace", find: "", with: "b", matchCase: false }), ["a"]);
check("hernoemen: voorstel", [commonBase(["Vox 1", "Vox 2"]), commonBase(["Vox L", "Vox R"]), commonBase(["Guitar", "Gtr"]), commonBase(["Take_01", "Take_02"]), commonBase([])], ["Vox", "Vox", "", "Take", ""]);

if (failures > 0) {
  console.log(`\n${failures} controle(s) mislukt (edits).`);
  process.exit(1);
}
console.log("Undo History, vastzetten en hernoemen kloppen.");
