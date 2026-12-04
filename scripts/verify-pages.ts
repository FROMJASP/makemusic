// Controles voor afdrukken: maten over systemen (src/lib/notation/pages.ts, stap 8 van
// docs/notatie.md). Draait in `pnpm verify:theory`. Alles met de hand uitgerekend met sp = 10.

import { barFixed, breakSystems, printPpq, paginate } from "../src/lib/notation/pages";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// Eerste maat van het stuk in C: sleutel 34, geen voortekens, maatsoort 26, ruimte 24, na de streep 6: 90.
check("eerste maat", barFixed({ start: true, sig: 0, keyNew: true, meterNew: true }, 10), { clefW: 34, keyW: 0, pre: 84, fixed: 90 });
// Een maat midden in een regel: 24 + 6.
check("maat in de regel", barFixed({ start: false, sig: 2, keyNew: false, meterNew: false }, 10), { clefW: 0, keyW: 0, pre: 24, fixed: 30 });
// Begin van een volgend systeem in D (twee kruizen): sleutel 34, voortekening 2 x 11 + 8 = 30, geen maatsoort, 24: pre 88.
check("begin van een systeem met twee kruizen", barFixed({ start: true, sig: 2, keyNew: false, meterNew: false }, 10), { clefW: 34, keyW: 30, pre: 88, fixed: 94 });

// Tien maten 4/4 in C, regel 500 breed, 20 per kwartnoot.
// Systeem 1: 90 + 80 = 170, dan 110 per maat: 170 + 3 x 110 = 500 past precies; vaste ruimte 90 + 3 x 30 = 180,
//   uitgevuld (500 - 180) / 16 = 20.
// Systeem 2: begin 34 + 24 + 6 = 64 (+80 = 144), dan 3 x 110: 474; een vijfde maakt 584. Vast 64 + 90 = 154,
//   uitgevuld (500 - 154) / 16 = 21.625.
// Systeem 3: maat 8 en 9: 144 + 110 = 254, minder dan 375 (driekwart): niet uitvullen.
const tien = Array.from({ length: 10 }, (_, i) => ({ len: 4, sig: 0, keyNew: i === 0, meterNew: i === 0 }));
check("tien maten", breakSystems(tien, 500, 20, 10), [
  { from: 0, to: 4, ppq: 20 },
  { from: 4, to: 8, ppq: 21.625 },
  { from: 8, to: 10, ppq: 20 },
]);
// Negen maten: het laatste systeem is maat 8 alleen (144 van 500): 20.
check("laatste systeem niet uitgevuld", breakSystems(tien.slice(0, 9), 500, 20, 10).at(-1), { from: 8, to: 9, ppq: 20 });
// Elf maten: laatste systeem 8, 9, 10: 144 + 2 x 110 = 364, nog steeds onder 375.
// Twaalf: 474, wel voller dan 375: uitgevuld zoals systeem 2, 21.625.
check("laatste systeem vol genoeg", breakSystems(Array.from({ length: 12 }, (_, i) => tien[Math.min(i, 9)]), 500, 20, 10).at(-1), { from: 8, to: 12, ppq: 21.625 });
// Eén maat die niet past (16 kwartnoten: 90 + 320 = 410 in 300) krijgt toch een eigen regel, krapper: (300 - 90) / 16.
check("te lange maat", breakSystems([{ len: 16, sig: 0, keyNew: true, meterNew: true }], 300, 20, 10), [{ from: 0, to: 1, ppq: 13.125 }]);

// Ruimte per kwartnoot op papier: 22 gedeeld door de kortste noot, tussen 36 en 120.
// Kwarten: 22 / 1 = 22, dus 36. Achtsten: 22 / 0,5 = 44. Zestienden: 88. 32sten: 176, dus 120.
// Pagina's van 100 hoog.
// Drie blokken van 40: twee passen (80), het derde niet (120): [0, 1] en [2].
check("pagina's vullen", paginate([{ h: 40 }, { h: 40 }, { h: 40 }], 100), [[0, 1], [2]]);
// Precies vol: 50 + 50 = 100 past.
check("precies vol", paginate([{ h: 50 }, { h: 50 }], 100), [[0, 1]]);
// Een nieuwe partij begint een nieuwe pagina, ook als er nog ruimte is; vooraan geeft dat geen lege pagina.
check("nieuwe partij", paginate([{ h: 30, newPage: true }, { h: 30, newPage: true }, { h: 30 }], 100), [[0], [1, 2]]);
// Een naam (20) die bij het systeem erna (30) hoort: 60 + 20 + 30 = 110 past niet, dus samen naar de volgende pagina.
check("naam blijft bij zijn systeem", paginate([{ h: 60 }, { h: 20, keepNext: true }, { h: 30 }], 100), [[0], [1, 2]]);
// Met 40 ervoor past het wel: 40 + 20 + 30 = 90.
check("naam en systeem passen nog", paginate([{ h: 40 }, { h: 20, keepNext: true }, { h: 30 }], 100), [[0, 1, 2]]);
// Een blok hoger dan een pagina (150) krijgt een eigen pagina; daarna gewoon verder.
check("te hoog blok", paginate([{ h: 30 }, { h: 150 }, { h: 30 }], 100), [[0], [1], [2]]);
// Titel en naam aan het eerste systeem, samen 10 + 10 + 90 = 110: kan niet anders dan samen (niet uit elkaar).
check("ketting blijft heel", paginate([{ h: 10, keepNext: true }, { h: 10, keepNext: true }, { h: 90 }], 100), [[0, 1, 2]]);

check("ruimte per kwartnoot", [1, 0.5, 0.25, 0.125].map((d) => printPpq(d, 10)), [36, 44, 88, 120]);

if (failures) {
  console.log(`\npagina's: ${failures} FOUT`);
  process.exit(1);
}
console.log("pagina's: alles klopt");
