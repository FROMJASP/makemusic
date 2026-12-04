// Controles voor samenvoegen en bijsnijden (stap 7 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import type { MidiClip, Note } from "../src/lib/midi";
import { healRegions, joinMidiClips, nextTransient, spanOf, trimClipTo, trimRegionTo } from "../src/lib/joinTrim";
import { plainTime, type Region } from "../src/lib/regions";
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
// 120 bpm in 4/4: een maat is 2 seconden.
const map = timeMap({ bpm: 120 });
const rt = plainTime(map);
const R = (id: string, start: number, offset: number, length: number, extra: Partial<Region> = {}): Region => ({ id, takeId: "t", start, offset, length, fadeIn: 0, fadeOut: 0, ...extra });
const pick = (r: Region | null) => r && [r.id, r.start, r.offset, r.length, r.fadeOut];

// Heal: twee stukken die naadloos aansluiten (maat 1 begint waar seconde 2 van het bestand zit).
check("heal twee", pick(healRegions([R("b", 1, 2, 2), R("a", 0, 0, 2)], rt)), ["a", 0, 0, 4, 0]);
check("heal drie, fade out van de laatste", pick(healRegions([R("a", 0, 0, 2), R("b", 1, 2, 2), R("c", 2, 4, 1, { fadeOut: 0.1 })], rt)), ["a", 0, 0, 5, 0.1]);
check("gat in het bestand: niet naadloos", healRegions([R("a", 0, 0, 2), R("b", 1, 2.5, 2)], rt), null);
check("fade ertussen: niet naadloos", healRegions([R("a", 0, 0, 2, { fadeOut: 0.05 }), R("b", 1, 2, 2)], rt), null);
check("ander bestand: niet naadloos", healRegions([R("a", 0, 0, 2), R("b", 1, 2, 2, { takeId: "u" })], rt), null);
check("ander volume: niet naadloos", healRegions([R("a", 0, 0, 2), R("b", 1, 2, 2, { gainDb: -3 })], rt), null);
check("één stuk: niets", healRegions([R("a", 0, 0, 2)], rt), null);
check("gain-lijnen mee", healRegions([R("a", 0, 0, 2, { gainLine: [{ at: 1, db: -2 }] }), R("b", 1, 2, 2, { gainLine: [{ at: 3, db: 1 }] })], rt)!.gainLine, [{ at: 1, db: -2 }, { at: 3, db: 1 }]);
// De spanne voor consolideren: van maat 0 tot het eind van een stuk van een seconde op maat 3 (een halve maat).
check("spanne", spanOf([R("a", 0, 0, 2), R("c", 3, 6, 1)], rt), { from: 0, to: 3.5 });

// Join van MIDI-blokken. Blok 1 op maat 0 (een maat): C op tel 0, D op tel 3,5 die over het eind loopt (wordt 0,5).
// Blok 2 op maat 2 met offset een halve maat (venster tellen 2 tot 6): E op tel 1 valt erbuiten, F op tel 2 komt op
// tel 8 van het nieuwe blok (maat 2 is tel 8, en het venster begint op tel 2 van de inhoud).
const N = (pitch: number, start: number, length: number): Note => ({ id: `n${pitch}`, pitch, start, length, vel: 100 });
const c1: MidiClip = { id: "c1", start: 0, bars: 1, notes: [N(60, 0, 1), N(62, 3.5, 2)] };
const c2: MidiClip = { id: "c2", start: 2, bars: 1, offset: 0.5, notes: [N(64, 1, 1), N(65, 2, 1)], cc: { cc1: [{ at: 3, v: 64 }] } as MidiClip["cc"] };
const j = joinMidiClips([c2, c1], map)!;
check("join: blok", [j.id, j.start, j.bars, j.offset], ["c1", 0, 3, undefined]);
check("join: noten", j.notes.map((n) => [n.pitch, n.start, n.length]), [[60, 0, 1], [62, 3.5, 0.5], [65, 8, 1]]);
check("join: controllers op hun plek", j.cc, { cc1: [{ at: 9, v: 64 }] });

// Bijsnijden tot de selectie: een region van 4 maten (8 s, bestand 10 s) tot maat 1..3.
const long = R("r", 0, 0, 8);
check("tot de selectie", pick(trimRegionTo(long, 1, 3, rt, 10)), ["r", 1, 2, 4, 0]);
check("erbuiten", trimRegionTo(long, 5, 6, rt, 10), null);
check("past er al in", pick(trimRegionTo(long, 0, 10, rt, 10)), ["r", 0, 0, 8, 0]);
check("blok tot de selectie", trimClipTo({ id: "k", start: 0, bars: 4 }, 1, 2, map), { id: "k", start: 1, bars: 1, offset: 1 });
check("blok erbuiten", trimClipTo({ id: "k", start: 0, bars: 1 }, 2, 3, map), null);

// Tab to transient.
check("volgende", nextTransient([1, 2.5, 4], 2.5, 1), 4);
check("vorige", nextTransient([1, 2.5, 4], 2.5, -1), 1);
check("geen volgende", nextTransient([1, 2.5, 4], 4, 1), null);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt`);
  process.exit(1);
}
console.log("samenvoegen en bijsnijden: alles klopt");
