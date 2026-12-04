// Controles voor slip op drumblokken (lijst punt 4). Draait in `pnpm verify:theory`. Met de hand.

import { slipPattern } from "../src/lib/clipSlip";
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
const c = { id: "c", start: 2, bars: 4, offset: 0 };
// Patroon van 1 maat, een kwart maat naar rechts: de inhoud begint nu een kwart eerder in het patroon, dus 0,75.
check("rechts", slipPattern(c, 0.25, 1, map).offset, 0.75);
check("links", slipPattern(c, -0.25, 1, map).offset, 0.25);
// Een hele patroonlengte verder is hetzelfde als niets.
check("rondje", slipPattern(c, 1, 1, map).offset, 0);
// Patroon van 2 maten, 3 maten naar links: 3 mod 2 = 1.
check("twee maten", slipPattern(c, -3, 2, map).offset, 1);
// Het blok zelf blijft staan.
check("plek blijft", [slipPattern(c, 0.5, 1, map).start, slipPattern(c, 0.5, 1, map).bars], [2, 4]);
// In 3/4: een patroonmaat is 4 kwarten, een maat op de tijdlijn 3; een maat naar links schuift 3/4 patroonmaat.
const m34 = timeMap({ bpm: 120, meters: [{ bar: 0, num: 3, den: 4 }] });
check("3/4", slipPattern({ ...c, start: 0 }, -1, 1, m34).offset, 0.75);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (slip op drumblokken).`);
  process.exit(1);
}
console.log("Slip op drumblokken: alle controles kloppen.");
