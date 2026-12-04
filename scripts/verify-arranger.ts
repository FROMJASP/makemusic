// Controles voor het arranger-spoor (docs/arranger.md). Draait in `pnpm verify:theory`. Met de hand uitgerekend
// (120 bpm, 4/4: een maat is 2 s).

import { valueAt } from "../src/lib/automation";
import { deleteSection, moveSection, nextSectionName, sectionSpans, sliceOf, splitSection } from "../src/lib/arranger";
import { plainTime, type Region } from "../src/lib/regions";
import type { SongData } from "../src/lib/song";
import { timeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
let n = 0;
const id = () => `n${++n}`;
let s = 0;
const sid = () => `S${++s}`;
const rtOf = (d: SongData) => plainTime(timeMap(d));
const R = (rid: string, start: number, length: number): Region => ({ id: rid, takeId: "t", start, offset: 0, length, fadeIn: 0, fadeOut: 0 });
// A (maat 0-2) B (2-4) C (4-6). Region x over A en B (0 tot 3, 6 s), region y in B (3 tot 4), MIDI-blok in C.
// Volume-lijn: 0 dB op 0, -12 op 6. Tempo: 100 vanaf maat 3 (in B), 120 vanaf 4 (C). Notitie op maat 2 (B).
const song = (): SongData => ({
  key: { tonic: "C", mode: "major" } as SongData["key"],
  bpm: 120,
  tempos: [{ bar: 3, bpm: 100 }, { bar: 4, bpm: 120 }],
  sections: [
    { id: "A", name: "Intro", bars: [{ chord: "C" }, { chord: "F" }] },
    { id: "B", name: "Verse", bars: [{ chord: "G" }, { chord: "Am" }] },
    { id: "C", name: "Chorus", bars: [{ chord: "Dm" }, { chord: "E" }] },
  ],
  tracks: [{ id: "t", name: "T", channel: 0, armed: false, automation: { volume: [{ at: 0, v: 0 }, { at: 6, v: -12 }] } }],
  regions: { t: [R("x", 0, 6), R("y", 3, 2)] },
  midiClips: { m: [{ id: "c", start: 4, bars: 1, notes: [] } as never] },
  notes: [{ id: "ly", name: "Lyrics", doc: { type: "doc", content: [{ type: "paragraph", attrs: { at: 2 } }] } }],
});
const order = (d: SongData) => d.sections.map((x) => `${x.id}:${x.bars.map((b) => b.chord).join(",")}`);

check("delen", sectionSpans(song()), [{ from: 0, to: 2 }, { from: 2, to: 4 }, { from: 4, to: 6 }]);
// Het stuk van B: x van 2 tot 3 (offset 4 s), y heel, tempo 120 op het begin en 100 vanaf 1, notitie op 0.
const sl = sliceOf(song(), 2, 4, rtOf(song()));
check("stuk regions", sl.regions.t.map((r) => [r.id, r6(r.start), r6(r.offset)]), [["x", 0, 4], ["y", 1, 0]]);
check("stuk tempo", [sl.bpm, sl.tempos], [120, [{ bar: 1, bpm: 100 }]]);
check("stuk notitie", sl.anchors, [{ note: "ly", block: 0, at: 0 }]);

// B achteraan: A C B.
let d = song();
const at = moveSection(d, 1, 3, false, rtOf, id, sid);
check("B achteraan: volgorde", order(d), ["A:C,F", "C:Dm,E", "B:G,Am"]);
check("B achteraan: index", at, 2);
check("B achteraan: MIDI-blok van C naar 2", d.midiClips!.m.map((c) => c.start), [2]);
check("B achteraan: notitie naar 4", d.notes![0].doc.content![0].attrs!.at, 4);
// y lag op maat 3 in B en staat nu op 5; het stuk van x uit B (offset 4 s) ligt op 4, het stuk uit A blijft op 0.
const t = d.regions!.t.map((r) => [r.id, r6(r.start), r6(r.offset)]);
check("B achteraan: regions", t.map(([, st, off]) => [st, off]).sort((p, q) => (p[0] as number) - (q[0] as number)), [[0, 0], [4, 4], [5, 0]]);
check("B achteraan: y houdt zijn id", t.some(([k, st]) => k === "y" && st === 5), true);
check("B achteraan: id's uniek", new Set(t.map(([k]) => k)).size, 3);
// Tempo: A 120, C 120, B: 120 en vanaf maat 5 100.
const m = timeMap(d);
check("B achteraan: tempo", [0.5, 2.5, 4.5, 5.5].map((b) => r6(m.bpmAt(b))), [120, 120, 120, 100]);
// De volumelijn van B (op 2: -4, op 4: -8) ligt nu op 4 tot 6.
const vol = d.tracks![0].automation!.volume;
check("B achteraan: lijn", [valueAt(vol, 4), valueAt(vol, 5.999)].map((v) => Math.round(v * 100) / 100), [-4, -8]);
check("B achteraan: lengte gelijk", d.sections.reduce((a, x) => a + x.bars.length, 0), 6);

// Een kopie van B vóór A: B A B C, de kopie met een nieuwe id.
d = song();
moveSection(d, 1, 0, true, rtOf, id, sid);
check("kopie: volgorde", d.sections.map((x) => x.id), ["S1", "A", "B", "C"]);
check("kopie: akkoorden mee", order(d)[0], "S1:G,Am");
check("kopie: lengte", d.sections.reduce((a, x) => a + x.bars.length, 0), 8);
check("kopie: tempo op 0 is dat van B", r6(timeMap(d).bpmAt(0)), 120);
check("kopie: 100 vanaf 1", r6(timeMap(d).bpmAt(1.5)), 100);
check("kopie: A daarna weer 120", r6(timeMap(d).bpmAt(2.5)), 120);
check("kopie: y op 5 en de kopie op 1", d.regions!.t.filter((r) => r.offset === 0 && r6(r.length) === 2).map((r) => r6(r.start)).sort(), [1, 5]);

// Weghalen: B weg, C sluit aan.
d = song();
deleteSection(d, 1, { rt: rtOf(d), newId: id });
check("weg: volgorde", order(d), ["A:C,F", "C:Dm,E"]);
check("weg: MIDI-blok naar 2", d.midiClips!.m.map((c) => c.start), [2]);
// Zelfde plek: niets.
d = song();
check("zelfde plek", [moveSection(d, 1, 1, false, rtOf, id, sid), moveSection(d, 1, 2, false, rtOf, id, sid), order(d).length], [1, 1, 3]);

// Knippen: B op maat 3 in tweeën; de nieuwe heet Section A (die naam is nog vrij), akkoorden blijven bij hun maat.
d = song();
check("knippen", [splitSection(d, 3, () => "N"), order(d)], [2, ["A:C,F", "B:G", "N:Am", "C:Dm,E"]]);
check("knippen: naam", d.sections[2].name, "Section A");
check("knippen op een grens niets", splitSection(song(), 2, () => "N"), null);
check("volgende naam", nextSectionName({ ...song(), sections: [{ id: "a", name: "Section A", bars: [] }] }), "Section B");

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (arranger).`);
  process.exit(1);
}
console.log("Arranger: alle controles kloppen.");
