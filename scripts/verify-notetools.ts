// Controles voor het gereedschap op noten (src/lib/noteTools.ts, stap 6a van docs/pianoroll.md). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { arpOrder, arpeggiate, flamNotes, splitByPitch, stampChords, strumNotes } from "../src/lib/noteTools";
import type { MidiClip, Note } from "../src/lib/midi";
import type { Key } from "../src/lib/theory";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const N = (id: string, pitch: number, start: number, length: number, vel = 100): Note => ({ id, pitch, start, length, vel });
let k = 0;
const fresh = () => `x${++k}`;
/** Toonhoogte, begin, lengte (en aanslag waar het telt). */
const brief = (l: Note[]) => l.map((n) => [n.pitch, n.start, n.length]);
const all = (l: Note[]) => new Set(l.map((n) => n.id));

// C E G tegelijk op tel 0, twee tellen lang.
const cmaj = [N("c", 60, 0, 2), N("e", 64, 0, 2), N("g", 67, 0, 2)];

// ---------------------------------------------------------------- strum
check("strum omhoog: laag eerst, eind blijft", brief(strumNotes(cmaj, all(cmaj), 0.25, "up")), [[60, 0, 2], [64, 0.25, 1.75], [67, 0.5, 1.5]]);
check("strum omlaag: hoog eerst", brief(strumNotes(cmaj, all(cmaj), 0.25, "down")), [[67, 0, 2], [64, 0.25, 1.75], [60, 0.5, 1.5]]);
check("strum laat een losse noot staan", brief(strumNotes([N("a", 60, 1, 1)], new Set(["a"]), 0.25, "up")), [[60, 1, 1]]);
check("strum: nooit korter dan de spreiding", brief(strumNotes([N("a", 60, 0, 0.25), N("b", 64, 0, 0.25)], new Set(["a", "b"]), 0.5, "up")), [[60, 0, 0.25], [64, 0.5, 0.5]]);
check("strum raakt alleen de gekozen noten", brief(strumNotes(cmaj, new Set(["c", "e"]), 0.25, "up")), [[60, 0, 2], [67, 0, 2], [64, 0.25, 1.75]]);

// ---------------------------------------------------------------- arpeggio
check("volgorde op", arpOrder([1, 2, 3], "up"), [1, 2, 3]);
check("volgorde neer", arpOrder([1, 2, 3], "down"), [3, 2, 1]);
check("volgorde op-neer zonder dubbele randen", arpOrder([1, 2, 3, 4], "updown"), [1, 2, 3, 4, 3, 2]);
check("op-neer met twee tonen", arpOrder([1, 2], "updown"), [1, 2]);
check("arpeggio op in achtsten", brief(arpeggiate(cmaj, all(cmaj), 0.5, "up", fresh).notes), [[60, 0, 0.5], [64, 0.5, 0.5], [67, 1, 0.5], [60, 1.5, 0.5]]);
check("arpeggio neer", brief(arpeggiate(cmaj, all(cmaj), 0.5, "down", fresh).notes), [[67, 0, 0.5], [64, 0.5, 0.5], [60, 1, 0.5], [67, 1.5, 0.5]]);
const long3 = [N("c", 60, 0, 3), N("e", 64, 0, 3), N("g", 67, 0, 3)];
check("arpeggio op-neer over drie tellen", arpeggiate(long3, all(long3), 0.5, "updown", fresh).notes.map((n) => n.pitch), [60, 64, 67, 64, 60, 64]);
const ragged = [N("c", 60, 0, 1.25), N("g", 67, 0, 1)];
check("arpeggio tot de langste noot, laatste korter", brief(arpeggiate(ragged, all(ragged), 0.5, "up", fresh).notes), [[60, 0, 0.5], [67, 0.5, 0.5], [60, 1, 0.25]]);
const mixed = [...cmaj, N("solo", 72, 3, 1)];
const arp = arpeggiate(mixed, all(mixed), 1, "up", fresh);
check("arpeggio laat een losse noot staan", brief(arp.notes), [[60, 0, 1], [64, 1, 1], [72, 3, 1]]);
check("arpeggio kiest de nieuwe noten en de losse", arp.ids.length, 3);
check("arpeggio houdt de aanslag van de toon", arpeggiate([N("a", 60, 0, 1, 30), N("b", 64, 0, 1, 90)], new Set(["a", "b"]), 0.5, "up", fresh).notes.map((n) => n.vel), [30, 90]);

// ---------------------------------------------------------------- flam
const fl = flamNotes([N("a", 38, 1, 0.5, 100), N("b", 38, 0.05, 0.5)], new Set(["a", "b"]), 0.125, fresh);
check("flam: voorslag ervoor, 60% aanslag, niet voor het begin", fl.notes.map((n) => [n.pitch, n.start, n.length, n.vel]), [[38, 0.05, 0.5, 100], [38, 0.875, 0.125, 60], [38, 1, 0.5, 100]]);
check("flam kiest de gekozen plus de voorslag", fl.ids.length, 3);

// ---------------------------------------------------------------- akkoord stempelen
const C: Key = { tonic: "C", mode: "major" };
const Am: Key = { tonic: "A", mode: "minor" };
const pitches = (l: Note[]) => l.map((n) => n.pitch);
check("drieklank op D in C: D F A", pitches(stampChords([N("d", 62, 0, 1)], new Set(["d"]), "triad", () => C, fresh).notes), [62, 65, 69]);
check("septiem op G3 in C: G B D F", pitches(stampChords([N("g", 55, 0, 1)], new Set(["g"]), "seventh", () => C, fresh).notes), [55, 59, 62, 65]);
check("drieklank op E in A mineur: E G B", pitches(stampChords([N("e", 64, 0, 1)], new Set(["e"]), "triad", () => Am, fresh).notes), [64, 67, 71]);
check("power: kwint en octaaf", pitches(stampChords([N("c", 60, 0, 1)], new Set(["c"]), "power", () => Am, fresh).notes), [60, 67, 72]);
check("een toon die er al staat niet dubbel", pitches(stampChords([N("c", 60, 0, 1), N("e", 64, 0, 1)], new Set(["c"]), "triad", () => C, fresh).notes), [60, 64, 67]);
check("toonsoort per plek", pitches(stampChords([N("a", 60, 0, 1), N("b", 60, 4, 1)], new Set(["a", "b"]), "triad", (b) => (b < 4 ? C : Am), fresh).notes), [60, 64, 67, 60, 64, 67]);
check("stempel houdt lengte en aanslag", stampChords([N("d", 62, 2, 1.5, 70)], new Set(["d"]), "triad", () => C, fresh).notes.map((n) => [n.start, n.length, n.vel]), [[2, 1.5, 70], [2, 1.5, 70], [2, 1.5, 70]]);
check("niet boven 127", pitches(stampChords([N("h", 120, 0, 1)], new Set(["h"]), "power", () => C, fresh).notes), [120, 127]);

// ---------------------------------------------------------------- splitsen per toonhoogte
const drums: MidiClip = { id: "m", start: 4, bars: 2, offset: 1, notes: [N("k1", 36, 0, 0.25), N("h", 42, 0, 0.25), N("k2", 36, 1, 0.25), N("s", 38, 2, 0.25)], cc: { cc1: [{ at: 0, v: 1 }] } as MidiClip["cc"] };
let ci = 0;
const parts = splitByPitch(drums, () => `p${++ci}`, fresh);
check("per toon een blok, laag eerst", parts.map((p) => [p.pitch, p.clip.notes.length]), [[36, 2], [38, 1], [42, 1]]);
check("blok houdt plek, lengte en offset, geen controllers", [parts[0].clip.id, parts[0].clip.start, parts[0].clip.bars, parts[0].clip.offset, parts[0].clip.cc], ["p1", 4, 2, 1, undefined]);
check("noten houden hun plek", brief(parts[0].clip.notes), [[36, 0, 0.25], [36, 1, 0.25]]);
check("leeg blok geeft niets", splitByPitch({ id: "x", start: 0, bars: 1, notes: [] }, fresh).length, 0);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (noteTools)`);
  process.exit(1);
}
console.log("noteTools: alle controles kloppen");
