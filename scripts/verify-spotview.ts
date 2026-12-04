// Controles voor Spot in een andere weergave (lijst punt 5). Draait in `pnpm verify:theory`. Met de hand.

import { parsePos } from "../src/lib/nudge";
import { cleanSpotView, formatAt, formatSpan, formatTc, formatTime } from "../src/lib/spotView";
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
check("tijd", formatTime(83.5), "1:23.500");
check("tijd met uur", formatTime(3723.25), "1:02:03.250");
check("tijd nul", formatTime(0), "0:00.000");
// 25 fps: 1,5 s is 00:00:01:13 (0,5 x 25 = 12,5, afgerond 13).
check("tc 25", formatTc(1.5, 25), "00:00:01:13");
check("tc 30", formatTc(61.2, 30), "00:01:01:06");
// Bijna een hele seconde: geen 30e beeld maar de volgende seconde.
check("tc rand", formatTc(1.999, 30), "00:00:02:00");
// 120 bpm, 4/4: maat 3 begint op 4 s.
check("plek maten", formatAt("bars", map, 2, 30), "3.1.000");
check("plek tijd", formatAt("time", map, 2, 30), "0:04.000");
check("plek tc", formatAt("tc", map, 2, 30), "00:00:04:00");
check("lengte maten", formatSpan("bars", map, 2, 3.5, 30), "1.2");
check("lengte tijd", formatSpan("time", map, 2, 3.5, 30), "0:03.000");
check("lengte tc", formatSpan("tc", map, 2, 3.5, 30), "00:00:03:00");
// Wat er staat kan je ook weer typen: zelfde plek terug.
for (const view of ["bars", "time", "tc"] as const) {
  const shown = formatAt(view, map, 2.25, 30);
  check(`terug lezen ${view}`, parsePos(shown, 0, map, 30), 2.25);
}
check("opruimen", [cleanSpotView("tc"), cleanSpotView("x")], ["tc", "bars"]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (Spot-weergave).`);
  process.exit(1);
}
console.log("Spot-weergave: alle controles kloppen.");
