// Controles voor transponeren per stuk (stap 9 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// Verwachte waarden met de hand uitgerekend.

import { setPitch } from "../src/lib/regions";
import { transposeClip, transposeNotes } from "../src/lib/transpose";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const N = (pitch: number) => ({ id: `n${pitch}`, pitch, start: 0, length: 1, vel: 100 });
// C4 (60) een kwint op is G4 (67); E4 (64) is B4 (71).
check("kwint op", transposeNotes([N(60), N(64)], 7).map((n) => n.pitch), [67, 71]);
// Een octaaf neer van A0 (21) kan niet onder 0: 9.
check("octaaf neer", transposeNotes([N(21)], -12).map((n) => n.pitch), [9]);
check("niet onder 0", transposeNotes([N(5)], -12).map((n) => n.pitch), [0]);
check("niet boven 127", transposeNotes([N(120)], 12).map((n) => n.pitch), [127]);
check("nul doet niets", transposeNotes([N(60)], 0)[0].pitch, 60);
const c = transposeClip({ id: "c", start: 0, bars: 1, notes: [N(60)], laps: [[N(62)], [N(64)]] }, -2);
check("blok met rondes", [c.notes[0].pitch, c.laps![0][0].pitch, c.laps![1][0].pitch], [58, 60, 62]);
// Audio: +1 en nog eens +1 is +2; terug op nul haalt de instelling weg; begrensd op twee octaven.
const r = { id: "r", takeId: "t", start: 0, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 };
check("region +2", setPitch(setPitch(r, 1), 2).pitch, 2);
check("region terug op 0", "pitch" in setPitch(setPitch(r, 1), 0), false);
check("region begrensd", setPitch(r, 30).pitch, 24);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (transponeren).`);
  process.exit(1);
}
console.log("Transponeren per stuk: alle controles kloppen.");
