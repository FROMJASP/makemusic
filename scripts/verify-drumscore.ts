// Controles voor drumnotatie (src/lib/notation/drums.ts en de percussiebalk in score.ts, stap 9 van docs/notatie.md).
// Draait in `pnpm verify:theory`. Alles met de hand uitgeschreven: plekken zoals Guitar Pro en MuseScore ze zetten
// (0 is de onderste lijn E4, 8 de bovenste F5, op een percussiebalk een klank per plek).

import { drumPlace, drumAtStep, drumStepMove } from "../src/lib/notation/drums";
import { clefsFor, keySigSteps } from "../src/lib/notation/layout";
import { buildScore, type ScoreNoteIn } from "../src/lib/notation/score";
import type { ScoreBar, ScoreSettings } from "../src/lib/notation/rhythm";
import type { Key } from "../src/lib/theory";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// GM-noot naar plek, kop en stem.
check("bassdrum", drumPlace(36), { step: 1, head: "normal", voice: 2 });
check("snare", drumPlace(38), { step: 5, head: "normal", voice: 1 });
check("gesloten hihat", drumPlace(42), { step: 9, head: "x", voice: 1 });
check("open hihat", drumPlace(46), { step: 9, head: "x", voice: 1, open: true });
check("hihat met de voet", drumPlace(44), { step: -1, head: "x", voice: 2 });
check("crash", drumPlace(49), { step: 10, head: "x", voice: 1 });
check("ride", drumPlace(51), { step: 8, head: "x", voice: 1 });
check("ride bell", drumPlace(53), { step: 8, head: "diamond", voice: 1 });
check("lage floor tom", drumPlace(41), { step: 2, head: "normal", voice: 1 });
check("side stick", drumPlace(37), { step: 5, head: "circleX", voice: 1 });
check("onbekende klank: midden met een x", drumPlace(80), { step: 4, head: "x", voice: 1 });

// Terug: een plek naar een klank (klikken in de editor).
check("plekken", [-1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(drumAtStep), [44, 36, 41, 43, 45, 38, 48, 50, 51, 42, 49, 55]);
// E4 (0) ligt even ver van D4 en F4: de hogere, de bassdrum. Ver onder: hihat met de voet; ver boven: splash.
check("tussen en buiten", [0, -5, 14].map(drumAtStep), [36, 44, 55]);

// Pijltjes: de klank op de volgende plek met een klank.
check("snare omhoog", drumStepMove(38, 1), 48);
check("snare omlaag", drumStepMove(38, -1), 45);
check("hihat omlaag", drumStepMove(42, -1), 51);
check("splash omhoog blijft", drumStepMove(55, 1), 55);
check("bassdrum omlaag", drumStepMove(36, -1), 44);
check("onbekend omhoog", drumStepMove(80, 1), 38);

// Balk.
check("sleutel", clefsFor("drums", [36, 38, 42]), ["perc"]);
check("geen voortekening, ook in D", keySigSteps({ tonic: "D", mode: "major" }, "perc"), { steps: [], sharps: false });

// Een rockgroove in D (de voortekening mag niets doen): hihat op elke achtste, snare op 2 en 4, bassdrum halve noten.
const bar: ScoreBar[] = [{ start: 0, len: 4, num: 4, den: 4 }];
const set: ScoreSettings = { q: 0.5, tuplets: false, clean: false, noOverlap: true };
const D: Key = { tonic: "D", mode: "major" };
const n = (id: string, pitch: number, start: number, length: number, voice?: number): ScoreNoteIn => ({ id, pitch, start, length, ...(voice ? { voice } : {}) });
const groove = [
  ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((t) => n(`h${t}`, 42, t, 0.5)),
  n("s1", 38, 1, 0.5),
  n("s3", 38, 3, 0.5),
  n("k0", 36, 0, 2),
  n("k2", 36, 2, 2),
];
const show = (st: ReturnType<typeof buildScore>[number]) =>
  st.bars[0].map((e) => `${e.at}v${e.voice ?? 0}${e.down ? "d" : "u"}:${e.heads.map((h) => `${h.step}${h.drum?.head ?? ""}${h.acc ?? ""}`).join(",") || "rust"}+${e.dur}`);
const rock = buildScore(groove, bar, () => D, "drums", set);
check("rock: één balk met de percussiesleutel", rock.map((s) => s.clef), ["perc"]);
check("rock: handen omhoog, voeten omlaag, geen voortekens", show(rock[0]), [
  "0v1u:9x+0.5", "0v2d:1normal+2",
  "0.5v1u:9x+0.5",
  "1v1u:5normal,9x+0.5",
  "1.5v1u:9x+0.5",
  "2v1u:9x+0.5", "2v2d:1normal+2",
  "2.5v1u:9x+0.5",
  "3v1u:5normal,9x+0.5",
  "3.5v1u:9x+0.5",
]);

// Alleen snare (stem 1): de stok blijft omhoog, ook op of boven de middelste lijn.
check("alleen snare: stok omhoog", show(buildScore([n("s", 38, 0, 4)], bar, () => D, "drums", set)[0]), ["0v0u:5normal+4"]);
// Een eigen keuze per noot geldt: de snare in stem 2 naast de hihat.
check("eigen stem", show(buildScore([n("h", 42, 0, 4), n("s", 38, 0, 4, 2)], bar, () => D, "drums", set)[0]), ["0v1u:9x+4", "0v2d:5normal+4"]);

if (failures) {
  console.log(`\ndrumnotatie: ${failures} FOUT`);
  process.exit(1);
}
console.log("drumnotatie: alles klopt");
