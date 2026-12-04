// Controles voor Session View (docs/sessionview.md). Draait in `pnpm verify:theory`. Met de hand (120 bpm, 4/4: 2 s per maat).

import { plainTime, type Region } from "../src/lib/regions";
import { ARRANGEMENT, bakeLaunches, clipFromMidi, clipFromRegion, emptySession, firstFree, nextBar, playingAt } from "../src/lib/sessionView";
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
const map = timeMap({ bpm: 120 });
const rt = plainTime(map);
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
let n = 0;
const id = () => `n${++n}`;
const R = (rid: string, start: number, length: number, offset = 0): Region => ({ id: rid, takeId: "t", start, offset, length, fadeIn: 0, fadeOut: 0 });

check("volgende maat spelend", [nextBar(2.3, true), nextBar(3, true)], [3, 4]);
check("volgende maat stil", [nextBar(2.3, false), nextBar(3, false)], [2, 3]);
// Een region van 3 s (1,5 maat) wordt een lus van 2 maten; een MIDI-blok van 0,75 maat een van 1.
check("clip audio", clipFromRegion("c", "x", R("r", 5, 3), rt).bars, 2);
check("clip midi", clipFromMidi("m", "y", { id: "k", start: 3, bars: 0.75, notes: [] }).bars, 1);
// Vakken: eerst vrij, dan een nieuwe scène.
const s = emptySession();
check("vrij vak", firstFree(s, "a", () => ({ id: "s2", name: "2" })), "s1");
s.slots.a = { s1: clipFromRegion("c1", "Loop", R("r", 0, 3, 1), rt) };
check("nieuwe scène", [firstFree(s, "a", () => ({ id: "s2", name: "2" })), s.scenes.length], ["s2", 2]);
s.slots.b = { s1: clipFromMidi("c2", "Keys", { id: "k", start: 0, bars: 1, notes: [{ id: "n", pitch: 60, start: 0, length: 1, vel: 100 }] }) };
// Een stuk met tijdlijn op a (region 0 tot 8) en b (MIDI-blok 0 tot 4).
const song = (): SongData => ({
  key: { tonic: "C", mode: "major" } as SongData["key"],
  sections: [{ id: "x", name: "X", bars: Array.from({ length: 16 }, () => ({ chord: "" })) }],
  tracks: [{ id: "a", name: "A", channel: 0, armed: false }, { id: "b", name: "B", channel: 1, armed: false }],
  regions: { a: [R("long", 0, 16)] },
  midiClips: { b: [{ id: "arr", start: 0, bars: 4, notes: [] }] },
  session: s,
});
// a start de lus op maat 2, b de MIDI-clip op 3 en stopt op 5; tot maat 7.
const d = bakeLaunches(song(), [{ track: "a", scene: "s1", at: 2 }, { track: "b", scene: "s1", at: 3 }, { track: "b", scene: null, at: 5 }], 7, rt, map, id);
const ra = d.regions!.a.map((r) => [r6(r.start), r6(r.offset), r6(r.length)]);
// Tijdlijn van a tot 2 (4 s), dan de lus (offset 1 s, 3 s lang) op 2 en 4, en op 6 ingekort tot 1 maat (2 s).
// Na `until` (7) gaat de tijdlijn gewoon door: het stuk van de lange region vanaf 14 s.
check("audio lus", ra, [[0, 0, 4], [2, 1, 3], [4, 1, 3], [6, 1, 2], [7, 14, 2]]);
const mb = d.midiClips!.b.map((c) => [r6(c.start), r6(c.bars)]);
check("midi: tijdlijn tot 3, clip op 3 en 4, stil vanaf 5", mb, [[0, 3], [3, 1], [4, 1]]);
check("origineel ongemoeid", song().regions!.a.length, 1);
// Terug naar de tijdlijn op 4: vanaf daar weer de tijdlijn.
const d2 = bakeLaunches(song(), [{ track: "a", scene: "s1", at: 2 }, { track: "a", scene: ARRANGEMENT, at: 4 }], 8, rt, map, id);
check("terug naar de tijdlijn", d2.regions!.a.map((r) => [r6(r.start), r6(r.offset), r6(r.length)]), [[0, 0, 4], [2, 1, 3], [4, 8, 8]]);
// Wat speelt er.
check("speelt", playingAt([{ track: "a", scene: "s1", at: 2 }, { track: "b", scene: null, at: 3 }, { track: "a", scene: ARRANGEMENT, at: 5 }], 3), { a: "s1", b: null });
check("niets", bakeLaunches(song(), [], 8, rt, map, id).regions!.a.length, 1);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (Session View).`);
  process.exit(1);
}
console.log("Session View: alle controles kloppen.");
