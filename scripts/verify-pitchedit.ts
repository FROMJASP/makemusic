// Controles voor toonhoogte per noot (stap 2 van docs/pitchcorrect.md). Draait in `pnpm verify:theory`. Met de hand.

import { editedAt, midiOf, notesOf, ratiosFor, readPitch, snapShift, type PitchTrack } from "../src/lib/pitchEdit";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const hzOf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
// 10 stappen A (69), 2 zonder toon, 10 stappen A+20 cent, 3 zonder, 8 stappen C (72), 1 stap ruis.
const hz = [
  ...Array(10).fill(hzOf(69)), 0, 0, ...Array(10).fill(hzOf(69.2)), 0, 0, 0, ...Array(8).fill(hzOf(72)), hzOf(80),
];
const t: PitchTrack = { hop: 0.008, hz };
const notes = notesOf(t);
// Het gat van 2 breekt niet (A en A+20 cent zijn één noot), het gat van 3 wel; de ene stap ruis telt niet als noot.
check("noten", notes.map((n) => [n.i0, n.i1, r3(n.center)]), [[0, 22, 69.1], [25, 33, 72]]);
// Een sprong midden in een stuk met toon: na 4 stappen een nieuwe noot vanaf de eerste afwijkende.
const leap: PitchTrack = { hop: 0.008, hz: [...Array(8).fill(hzOf(60)), ...Array(8).fill(hzOf(62))] };
check("sprong", notesOf(leap).map((n) => [n.i0, n.i1, r3(n.center)]), [[0, 8, 60], [8, 16, 62]]);
// Een korte uitschieter (2 stappen) breekt niet.
const blip: PitchTrack = { hop: 0.008, hz: [...Array(6).fill(hzOf(60)), hzOf(63), hzOf(63), ...Array(6).fill(hzOf(60))] };
check("uitschieter", notesOf(blip).map((n) => [n.i0, n.i1]), [[0, 14]]);
check("snap", r3(snapShift({ i0: 0, i1: 1, center: 69.3 })), -0.3);
// Rechttrekken: 100% is het midden plus de verschuiving, 50% de helft van de afwijking.
const n0 = { i0: 0, i1: 4, center: 60 };
const vib: PitchTrack = { hop: 0.008, hz: [hzOf(60.4), hzOf(59.6), hzOf(60.4), hzOf(59.6)] };
check("recht", r3(editedAt(vib, n0, { shift: 0, flatten: 1 }, 0)!), 60);
check("half recht", r3(editedAt(vib, n0, { shift: 1, flatten: 0.5 }, 0)!), 61.2);
check("zonder bewerking", r3(editedAt(vib, n0, undefined, 1)!), 59.6);
// Verhoudingen: zonder bewerkingen overal 1; een noot een halve toon omhoog geeft in het midden 2^(1/12).
check("niets", ratiosFor(t, notes, {}).every((r) => r === 1), true);
const rs = ratiosFor(t, notes, { 1: { shift: 1, flatten: 0 } });
check("halve toon in het midden", r3(rs[29]), r3(Math.pow(2, 1 / 12)));
check("buiten de noot 1", rs[10], 1);
check("overgang aan de rand", rs[24] > 1 && rs[24] < rs[29], true);
// Antwoord van de motor lezen.
const buf = new Float32Array([0.008, 220, 0, 230]).buffer;
check("lezen", readPitch(buf), { hop: Math.fround(0.008), hz: [220, 0, 230] });
check("midi", r3(midiOf(440)), 69);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (toonhoogte per noot).`);
  process.exit(1);
}
console.log("Toonhoogte per noot: alle controles kloppen.");
