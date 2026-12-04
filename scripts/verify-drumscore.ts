// Controles voor drumnotatie (src/lib/notation/drums.ts en de percussiebalk in score.ts, stap 9 van docs/notatie.md).
// Draait in `pnpm verify:theory`. Alles met de hand uitgeschreven: plekken zoals Guitar Pro en MuseScore ze zetten
// (0 is de onderste lijn E4, 8 de bovenste F5, op een percussiebalk een klank per plek).

import { drumPlace, drumAtStep, drumStepMove, drumGestures, flamHit, patternScoreNotes, rollHits, rollStrokes } from "../src/lib/notation/drums";
import { timeMap } from "../src/lib/tempoMap";
import type { SongData } from "../src/lib/song";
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

// Ghost notes, flams en rolls uit gewone slagen.
const hit = (id: string, pitch: number, start: number, vel: number, length = 0.25) => ({ id, pitch, start, length, vel });
const gest = (xs: ReturnType<typeof hit>[]) => {
  const g = drumGestures(xs);
  return { notes: g.notes.map((x) => `${x.id}@${x.start}+${x.length}`), marks: [...g.marks.entries()].sort() };
};
// Aanslag 30 is een ghost note, 41 niet (grens 40).
check("ghost note", gest([hit("a", 38, 0, 30), hit("b", 38, 1, 41)]), { notes: ["a@0+0.25", "b@1+0.25"], marks: [["a", { ghost: true }]] });
// Een zachte snare een 64ste (1/16 kwart) voor een harde: flam; de voorslag valt weg.
check("flam", gest([hit("g", 38, 0.9375, 50, 0.0625), hit("m", 38, 1, 100)]), { notes: ["m@1+0.25"], marks: [["m", { flam: true }]] });
// De eerste harder dan de tweede, of een 32ste ervoor: geen flam.
check("geen flam als de eerste harder is", gest([hit("g", 38, 0.9375, 100, 0.0625), hit("m", 38, 1, 50)]).notes, ["g@0.9375+0.0625", "m@1+0.25"]);
check("geen flam op een 32ste afstand", gest([hit("g", 38, 0.875, 50, 0.125), hit("m", 38, 1, 100)]).notes, ["g@0.875+0.125", "m@1+0.25"]);
// Vier 32sten vanaf 0: één noot van een halve tel (0,375 + 0,125) met drie strepen.
check("roll van 32sten", gest([0, 0.125, 0.25, 0.375].map((q, k) => hit(`r${k}`, 38, q, 80, 0.125))), { notes: ["r0@0+0.5"], marks: [["r0", { roll: 3 }]] });
// 64sten: ook drie strepen, vier slagen samen een kwart van een tel.
check("roll van 64sten", gest([0, 0.0625, 0.125, 0.1875].map((q, k) => hit(`r${k}`, 38, q, 80, 0.0625))), { notes: ["r0@0+0.25"], marks: [["r0", { roll: 3 }]] });
// Twee slagen op een 32ste is nog geen roll; zestienden ook niet (die schrijf je gewoon).
check("twee slagen geen roll", gest([hit("a", 38, 0, 80, 0.125), hit("b", 38, 0.125, 80, 0.125)]).notes, ["a@0+0.125", "b@0.125+0.125"]);
check("zestienden geen roll", gest([0, 0.25, 0.5].map((q, k) => hit(`s${k}`, 42, q, 80))).notes, ["s0@0+0.25", "s1@0.25+0.25", "s2@0.5+0.25"]);
// Een roll op de snare en een gewone hihat tegelijk: alleen de snare wordt één noot.
check("roll naast een andere klank", gest([...[0, 0.125, 0.25].map((q, k) => hit(`r${k}`, 38, q, 80, 0.125)), hit("h", 42, 0, 80, 0.5)]).notes, ["r0@0+0.375", "h@0+0.5"]);
// Een roll van acht 32sten op tel 1 en een gewone kwart op tel 2 (ook een 32ste na de laatste slag): de kwart hoort er
// niet bij, want hij is langer dan de afstand.
check("roll stopt voor een gewone noot", gest([...Array.from({ length: 8 }, (_, k) => hit(`r${k}`, 38, k * 0.125, 90, 0.125)), hit("q", 38, 1, 90, 1)]).notes, ["r0@0+1", "q@1+1"]);
check("strepen per afstand", [0.5, 0.25, 0.125, 0.0625].map(rollStrokes), [1, 2, 3, 3]);
check("flam maken", flamHit(hit("m", 38, 1, 100), "g"), { id: "g", pitch: 38, start: 0.9375, length: 0.0625, vel: 55 });
let nid = 0;
check("roll maken", rollHits(hit("m", 38, 2, 90, 0.5), () => `n${++nid}`).map((x) => `${x.id}@${x.start}+${x.length}`), ["m@2+0.125", "n1@2.125+0.125", "n2@2.25+0.125", "n3@2.375+0.125"]);

// Een drumpatroon in notatie: hihat op de achtsten (0,8), snare op 2 en 4, bassdrum op 1 en 3, een ghost snare op stap 7
// (0,2). Swing 2/3 telt niet mee. Lengtes tot de volgende slag in de stem, hooguit tot de volgende tel:
// tel 1: bassdrum (stem 2, volgende op 2, de tel eindigt op 1) 1; hihat tot de hihat op 0,5: 0,5.
// 1,5: hihat tot de ghost snare op 1,75: 0,25; de ghost snare tot 2: 0,25, aanslag 0,2 x 127 = 25.
// 3,5: de laatste hihat tot het eind van de tel: 0,5. Hihat 0,8 x 127 = 101,6 is 102, de rest 127.
const kit = {
  pads: [{ id: "k", sound: "kick" as const }, { id: "s", sound: "snare" as const }, { id: "h", sound: "hatClosed" as const }],
  patterns: [{
    id: "p", name: "P", steps: 16, swing: 2 / 3, swingOn: 16 as const,
    hits: { h: [0.8, 0, 0.8, 0, 0.8, 0, 0.8, 0, 0.8, 0, 0.8, 0, 0.8, 0, 0.8, 0], s: [0, 0, 0, 0, 1, 0, 0, 0.2, 0, 0, 0, 0, 1, 0, 0, 0], k: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0] },
  }],
};
const pmap = timeMap({ bpm: 120 } as SongData);
check("patroon in notatie", patternScoreNotes(kit, [{ id: "c", patternId: "p", start: 0, bars: 1 }], pmap).map((x) => `${x.start}:${x.pitch}+${x.length}v${x.vel}`), [
  "0:36+1v127", "0:42+0.5v102", "0.5:42+0.5v102", "1:38+0.5v127", "1:42+0.5v102", "1.5:42+0.25v102", "1.75:38+0.25v25",
  "2:36+1v127", "2:42+0.5v102", "2.5:42+0.5v102", "3:38+0.5v127", "3:42+0.5v102", "3.5:42+0.5v102",
]);
// Een gedempte pad staat er niet in; een blok van twee maten herhaalt het patroon (13 slagen per maat).
check("gedempt", patternScoreNotes({ ...kit, pads: kit.pads.map((x) => (x.id === "h" ? { ...x, mute: true } : x)) }, [{ id: "c", patternId: "p", start: 0, bars: 1 }], pmap).length, 5);
check("twee maten", patternScoreNotes(kit, [{ id: "c", patternId: "p", start: 0, bars: 2 }], pmap).length, 26);

if (failures) {
  console.log(`\ndrumnotatie: ${failures} FOUT`);
  process.exit(1);
}
console.log("drumnotatie: alles klopt");
