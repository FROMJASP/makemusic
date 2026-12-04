// Controles voor clip gain (stap 3 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import { addPoint, cleanLine, gainKnots, knotGainAt, lineDbAt, lineFrom, LINE_STEPS, movePoint, removePoint, reverseLine, shiftPoints } from "../src/lib/clipGain";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const near = (name: string, a: number, e: number, tol = 1e-6) => check(name, Math.abs(a - e) < tol ? e : a, e);

const line = [{ at: 1, db: -6 }, { at: 3, db: 0 }];
// Halverwege 1 en 3 (op 2) ligt de lijn recht in dB op -3; ervoor vlak -6, erna vlak 0.
near("lijn halverwege", lineDbAt(line, 2), -3);
near("lijn voor het eerste punt", lineDbAt(line, 0), -6);
near("lijn na het laatste punt", lineDbAt(line, 9), 0);
near("geen lijn", lineDbAt(undefined, 2), 0);

check("netjes: sorteren, dubbel weg, begrenzen", cleanLine([{ at: 2, db: 1 }, { at: 1, db: -99 }, { at: 2, db: 5 }]), [{ at: 1, db: -48 }, { at: 2, db: 5 }]);
check("leeg is geen lijn", cleanLine([]), undefined);

// Knikpunten voor een region van offset 0,5 en lengte 2 (bestand 0,5 tot 2,5): punt 1 (-6 dB) en 3 (0 dB)
// liggen eromheen; ertussen LINE_STEPS - 1 tussenpunten op 1,25, 1,5 ... 2,75. Het tussenpunt op 2,5 valt
// precies op het eind, dus 2,75 en 3 vallen weg: 1, 1,25 ... 2,5 is zeven punten. Alles vanaf 0,5.
const k = gainKnots(line, 0.5, 2);
check("aantal knikpunten", k.length, LINE_STEPS - 1);
near("eerste knik op 0,5 voor het begin", k[0][0], 0.5);
near("eerste knik -6 dB", k[0][1], 0.5011872);
near("tweede knik op 1,25 - 0,5", k[1][0], 0.75);
// Op 1,25 is de lijn -6 + 6/8 = -5,25 dB = 10^-0,2625 = 0,5463865.
near("tweede knik -5,25 dB", k[1][1], 0.5463865);
near("laatste knik op 2,5 - 0,5", k[k.length - 1][0], 2);
// Tussen twee knikken recht in versterking: halverwege 0,75 en 1,0 (bestand 1,25 en 1,5, -5,25 en -4,5 dB):
// (0,5463865 + 0,5956621) / 2 = 0,5710243.
near("recht tussen knikken", knotGainAt(k, 0.875), 0.5710243);
near("voor de eerste knik vlak", knotGainAt(k, -1), 0.5011872);
// Een region die helemaal na de lijn ligt: alleen het laatste punt.
check("region na de lijn", gainKnots(line, 5, 1).map(([x, v]) => [x, Math.round(v * 1e6) / 1e6]), [[-2, 1]]);
// Gelijke punten: geen tussenpunten.
check("vlak stuk zonder tussenpunten", gainKnots([{ at: 0, db: -6 }, { at: 1, db: -6 }], 0, 1).length, 2);

check("punt erbij klinkt niet anders", addPoint(line, 2), [{ at: 1, db: -6 }, { at: 2, db: -3 }, { at: 3, db: 0 }]);
check("punt erbij met waarde", addPoint(undefined, 0.5, 2), [{ at: 0.5, db: 2 }]);
check("punt verschuift niet voorbij zijn buur", movePoint(line, 0, 5, -2), [{ at: 2.9999, db: -2 }, { at: 3, db: 0 }]);
check("punt weg", removePoint(line, 1), [{ at: 1, db: -6 }]);
check("laatste punt weg is geen lijn", removePoint([{ at: 1, db: 0 }], 0), undefined);
check("stuk omhoog", shiftPoints(line, [0, 1], 2), [{ at: 1, db: -4 }, { at: 3, db: 2 }]);
// Omgedraaid geluid van 4 s: 1 wordt 3, 3 wordt 1.
check("omgedraaid", reverseLine(line, 4), [{ at: 1, db: 0 }, { at: 3, db: -6 }]);
// PROCESS van een region op 2 tot 4 in het bestand: punt 3 (0 dB) wordt 1; op 2 gaf de lijn -3, op 4 vlak 0.
check("lijn naar een nieuw bestand", lineFrom(line, 2, 2), [{ at: 0, db: -3 }, { at: 1, db: 0 }, { at: 2, db: 0 }]);
check("geen lijn naar een nieuw bestand", lineFrom(undefined, 2, 2), undefined);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt`);
  process.exit(1);
}
console.log("clip gain: alles klopt");
