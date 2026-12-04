// Controles voor de bewerkstanden (stap 5 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import { cleanEditMode, closeGaps, mergeGaps, moveSnap, shiftAfter } from "../src/lib/editMode";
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
const P = (id: string, start: number) => ({ id, start });
const starts = (l: { start: number }[]) => l.map((x) => Math.round(x.start * 1e6) / 1e6);

const list = [P("a", 0), P("b", 2), P("c", 4), P("d", 6)];
// Achter maat 2 (ook b zelf) een maat later.
check("schuiven vanaf 2", starts(shiftAfter(list, 2, 1)), [0, 3, 5, 7]);
check("schuiven, b zelf niet", starts(shiftAfter(list, 2, 1, "b")), [0, 2, 5, 7]);
check("terug, nooit voor nul", starts(shiftAfter(list, 2, -5)), [0, 0, 0, 1]);
check("niets", shiftAfter(list, 2, 0), list);

// Gaten: [1,2] en [1,5;3] raken elkaar: samen [1,3]. [5,5] is leeg.
check("gaten samen", mergeGaps([{ from: 1.5, to: 3 }, { from: 1, to: 2 }, { from: 5, to: 5 }]), [{ from: 1, to: 3 }]);
check("gaten los", mergeGaps([{ from: 4, to: 5 }, { from: 1, to: 2 }]), [{ from: 1, to: 2 }, { from: 4, to: 5 }]);
// b (2 tot 4) weg: c en d twee maten terug.
check("dichtschuiven", starts(closeGaps([P("a", 0), P("c", 4), P("d", 6)], [{ from: 2, to: 4 }])), [0, 2, 4]);
// Twee gaten [1,2] en [4,5]: c op 4 schuift 1 terug (alleen [1,2] eindigt ervoor), d op 6 schuift 2 terug.
check("twee gaten", starts(closeGaps(list, [{ from: 1, to: 2 }, { from: 4, to: 5 }])), [0, 1, 3, 4]);
// Dezelfde plek op twee sporen weg (alle sporen): één keer dichtschuiven, niet twee keer.
check("dubbel gat telt een keer", starts(closeGaps([P("d", 6)], [{ from: 2, to: 4 }, { from: 2, to: 4 }])), [4]);

// Relatief raster: een stuk op 1,1 maat met raster 1/4 (0,25) en 0,6 maat gesleept: 2 stappen (0,5), dus 1,6.
const map = timeMap({ bpm: 120 });
check("relatief", Math.round(moveSnap(1.1, 0.6, 0.25, map, true) * 1e6) / 1e6, 1.6);
// Absoluut: 1,7 naar het dichtstbijzijnde kwart: 1,75.
check("absoluut", Math.round(moveSnap(1.1, 0.6, 0.25, map) * 1e6) / 1e6, 1.75);
check("vrij", Math.round(moveSnap(1.1, 0.6, 0, map, true) * 1e6) / 1e6, 1.7);

check("instellingen netjes", cleanEditMode({ shuffle: true, all: false, gridRel: "ja" }), { shuffle: true });
check("leeg", cleanEditMode(null), {});

if (failures) {
  console.log(`\n${failures} controle(s) mislukt`);
  process.exit(1);
}
console.log("bewerkstanden: alles klopt");
