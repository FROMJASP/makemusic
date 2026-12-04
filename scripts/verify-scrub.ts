// Controles voor scrubben (stap 9d van docs/regions-ux.md). Draait in `pnpm verify:theory`. Verwacht met de hand.

import { SCRUB_MAX, SCRUB_MIN, scrubNeedsMore, scrubSpan, shouldPlay, snippetFrames, snippetSeconds } from "../src/lib/scrub";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
// 50 ms tussen bewegingen: 75 ms stukje. Heel snel (10 ms): de ondergrens. Stilstaan: de bovengrens.
check("gewoon", snippetSeconds(50), 0.075);
check("snel", snippetSeconds(10), SCRUB_MIN);
check("stil", snippetSeconds(2000), SCRUB_MAX);
check("eerste", snippetSeconds(NaN), SCRUB_MAX);
// Eerste beweging altijd; binnen 35 ms niet; niet verschoven niet.
check("eerste speelt", shouldPlay(0, 0, null, 1), true);
check("te snel", shouldPlay(100, 120, 1, 1.5), false);
check("stilgestaan", shouldPlay(100, 200, 1, 1.001), false);
check("verder", shouldPlay(100, 200, 1, 1.1), true);
// 1,5 s op 48 kHz, 80 ms: 72000 tot 75840.
check("monsters", snippetFrames(1.5, 0.08, 48000), [72000, 75840]);
check("nooit voor nul", snippetFrames(-1, 0.08, 48000), [0, 3840]);

// Het stuk voor de leeskop: 6 s ervoor en erna. Op 10 s bij 48 kHz: 4 s tot 16 s. Bij het begin niet voor nul.
check("stuk", scrubSpan(10, 48000), [192000, 768000]);
check("stuk bij het begin", scrubSpan(2, 48000), [0, 384000]);
// Een nieuw stuk als de muis binnen 1,5 s van een rand komt; de rand op nul telt niet.
check("midden", scrubNeedsMore(480000, 192000, 768000, 48000), false);
check("bijna eind", scrubNeedsMore(700000, 192000, 768000, 48000), true);
check("bijna begin", scrubNeedsMore(200000, 192000, 768000, 48000), true);
check("begin op nul", scrubNeedsMore(1000, 0, 384000, 48000), false);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (scrubben).`);
  process.exit(1);
}
console.log("Scrubben: alle controles kloppen.");
