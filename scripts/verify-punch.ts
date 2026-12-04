// Punch in/out (docs/punch.md): de rekensom van punch.ts tegen waarden die met de hand zijn uitgerekend.
// npx tsx scripts/verify-punch.ts
import { cleanPunch, punchRun, punchSegment, quickPairs, quickPieces, unwrapNear } from "../src/lib/punch";
import { TimeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}
const SR = 48000;

// Een opname waarvan monster 0 op tijdbalkmonster 1000 hoort, 10 s lang. Punch van 1 s (48000) tot 2 s (96000).
// Zonder handle de hele opname: van 0 tot 480000, de region begint 47000 monsters in de take (979,1666... ms) en is
// precies 1 s.
check("punch in de opname", punchSegment(48000, 96000, 1000, 480000, SR), { fileFrom: 0, fileTo: 480000, offsetMs: (47000 / SR) * 1000, lengthSec: 1 });
// Met 0,5 s handle: van 47000 - 24000 = 23000 tot 95000 + 24000 = 119000; de region 24000 monsters (500 ms) in de take.
check("met een handle van 0,5 s", punchSegment(48000, 96000, 1000, 480000, SR, 0.5), { fileFrom: 23000, fileTo: 119000, offsetMs: 500, lengthSec: 1 });
// Handle langer dan wat ervoor ligt: vanaf 0 (er ligt maar 47000 monsters voor).
check("handle tot het begin van de opname", punchSegment(48000, 96000, 1000, 480000, SR, 2)?.fileFrom, 0);
// Een opname die pas na het punch-in-punt begon (S = 60000): de take begint met 12000 monsters stilte (fileFrom -12000),
// dus monster 0 van de take is tijdbalkmonster 48000 en de region begint op 0 ms van de take; lengte nog steeds tot B: 1 s.
check("opname begon te laat: stilte ervoor", punchSegment(48000, 96000, 60000, 480000, SR), { fileFrom: -12000, fileTo: 480000, offsetMs: 0, lengthSec: 1 });
// Gestopt voor het punch-out-punt: de opname loopt tot 1000 + 72000 = 73000, dus 25000 monsters region.
check("gestopt voor punch out", punchSegment(48000, 96000, 1000, 72000, SR)?.lengthSec, 25000 / SR);
// Gestopt voor het punch-in-punt: niets. En korter dan 50 ms (2400 monsters): niets.
check("gestopt voor punch in", punchSegment(48000, 96000, 1000, 40000, SR), null);
check("korter dan 50 ms", punchSegment(48000, 50000, 0, 480000, SR), null);

// De doorloop bij 120 bpm in 4/4 (een maat is 2 s). Punch van maat 4 tot 6, pre-roll 2 s (een maat), post-roll 1 s
// (een halve maat): spelen vanaf 3, stoppen op 6,5.
const map = new TimeMap({ bpm: 120 });
check("pre- en post-roll", punchRun({ from: 4, to: 6 }, 2, 1, map, 32), { begin: 3, from: 4, to: 6, stopAt: 6.5 });
// Zonder pre- en post-roll precies het bereik; een omgedraaid bereik wordt rechtgezet.
check("zonder rol, omgedraaid", punchRun({ from: 6, to: 4 }, 0, 0, map, 32), { begin: 4, from: 4, to: 6, stopAt: 6 });
// Pre-roll niet voor maat 0: punch vanaf 0,25 met 2 s ervoor begint op 0.
check("pre-roll niet voor 0", punchRun({ from: 0.25, to: 1 }, 2, 0, map, 32).begin, 0);
// Post-roll niet voorbij het eind van het stuk (8 maten): punch tot 7,75 met 1 s erna stopt op 8.
check("post-roll tot het eind", punchRun({ from: 7, to: 7.75 }, 0, 1, map, 8).stopAt, 8);
// Een punch die voorbij het eind ligt stopt op zijn eigen eind.
check("punch voorbij het eind", punchRun({ from: 9, to: 10 }, 0, 1, map, 8).stopAt, 10);
// Met een tempowissel: vanaf maat 4 60 bpm (een maat is 4 s). Post-roll 2 s na maat 6 is een halve maat: 6,5.
// Pre-roll 2 s voor maat 4 ligt nog in 120 bpm: een maat terug, 3.
const map2 = new TimeMap({ bpm: 120, tempos: [{ bar: 4, bpm: 60, ramp: false }] });
check("tempowissel", punchRun({ from: 4, to: 6 }, 2, 2, map2, 32), { begin: 3, from: 4, to: 6, stopAt: 6.5 });

// Quick punch: aan op 100, uit op 200, aan op 300 en nog aan bij het stoppen op 450.
check("quick punch: paren", quickPairs([100, 200, 300], 450), [[100, 200], [300, 450]]);
check("quick punch: niets", quickPairs([], 450), []);

// Quick punch in een lus van 1000 tot 2000 (lengte 1000). Status: plek 1100 in ronde 2 = uitgerold 1100 + 2000 = 3100.
// De plek van het scherm 1950 (net voor het eind van de ronde): 1950 + 1000 = 2950 ligt het dichtst bij 3100.
const lp = { start: 1000, len: 1000 };
check("uitrollen: dichtst bij de status", unwrapNear(1950, 3100, lp), 2950);
// Het scherm is net over de grens (1020) terwijl de status nog op 1980 in ronde 1 staat (2980): 1020 + 2000 = 3020.
check("uitrollen: net over de grens", unwrapNear(1020, 2980, lp), 3020);
check("uitrollen zonder lus", unwrapNear(1500, 9000, null), 1500);
// In ronde 0 van 1500 tot ronde 2 op 1300 (uitgerold 3300): drie stukken, 1500-2000 op 1500, 2000-3000 op 1000 (heel
// ronde 1), 3000-3300 op 1000.
check("lus: over twee grenzen", quickPieces([1500, 3300], 0, lp), [{ a: 1500, b: 2000, at: 1500 }, { a: 2000, b: 3000, at: 1000 }, { a: 3000, b: 3300, at: 1000 }]);
// Binnen één ronde (ronde 1, 2200-2600) blijft het één stuk op 1200; open tot het stoppen op 4100: 3800-4000 op 1800 en 4000-4100 op 1000.
check("lus: binnen een ronde en open tot stop", quickPieces([2200, 2600, 3800], 4100, lp), [{ a: 2200, b: 2600, at: 1200 }, { a: 3800, b: 4000, at: 1800 }, { a: 4000, b: 4100, at: 1000 }]);
check("zonder lus: de paren", quickPieces([100, 200, 300], 450, null), [{ a: 100, b: 200, at: 100 }, { a: 300, b: 450, at: 300 }]);
check("quick punch: uit voor aan valt weg", quickPairs([100, 100, 300, 250], 450), []);

check("schoon: omgedraaid", cleanPunch({ from: 5, to: 2 }), { from: 2, to: 5 });
check("schoon: niet voor 0", cleanPunch({ from: -1, to: 2 }), { from: 0, to: 2 });
check("schoon: te kort of kapot", [cleanPunch({ from: 1, to: 1.01 }), cleanPunch({ from: 1 }), cleanPunch(null), cleanPunch({ from: NaN, to: 2 })], [null, null, null, null]);

if (failures) {
  console.log(`\nPunch: ${failures} fout(en)`);
  process.exit(1);
}
console.log("Punch: alle controles kloppen.");
