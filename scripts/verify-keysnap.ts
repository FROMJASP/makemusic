/**
 * Noten op de toonsoort (piano roll). De verwachte waarden zijn met de hand uitgeschreven uit de
 * ladders, niet uit de code overgenomen.
 *
 * Draaien met: pnpm verify:theory (of tsx scripts/verify-keysnap.ts)
 */

import { scalePitchClasses, type Key } from "../src/lib/theory";
import { fitToKey, inKey, keyAtBar, keySegments, noteBar, scaleSteps, snapPitch, stepInKey } from "../src/lib/keySnap";
import { TimeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

const K = (tonic: string, mode: "major" | "minor" = "major"): Key => ({ tonic, mode });
const C = K("C");
const Em = K("E", "minor");

// Ladders, uitgeschreven: C D E F G A B; A B C D E F G; F# G# A# B C# D# E#; Eb F Gb Ab Bb Cb Db;
// Bb C D Eb F G A; C# D# E F# G# A B.
check("ladder C majeur", scalePitchClasses(C), [0, 2, 4, 5, 7, 9, 11]);
check("ladder A mineur", scalePitchClasses(K("A", "minor")), [9, 11, 0, 2, 4, 5, 7]);
check("ladder F# majeur", scalePitchClasses(K("F#")), [6, 8, 10, 11, 1, 3, 5]);
check("ladder Eb mineur", scalePitchClasses(K("Eb", "minor")), [3, 5, 6, 8, 10, 11, 1]);
check("ladder Bb majeur", scalePitchClasses(K("Bb")), [10, 0, 2, 3, 5, 7, 9]);
check("ladder C# mineur", scalePitchClasses(K("C#", "minor")), [1, 3, 4, 6, 8, 9, 11]);

// In de toonsoort: 60 C, 61 C#, 66 F#, 70 Bb, 71 B.
check("in C: C, C#, F#, Bb, B", [60, 61, 66, 70, 71].map((p) => inKey(p, C)), [true, false, false, false, true]);
check("in F: C, C#, F#, Bb, B", [60, 61, 66, 70, 71].map((p) => inKey(p, K("F"))), [true, false, false, true, false]);
check("in E mineur: E, F, F#, G, D#", [64, 65, 66, 67, 63].map((p) => inKey(p, Em)), [true, false, true, true, false]);

// Naar de toonsoort: buiten de ladder ligt een noot altijd midden in een hele toon.
check("C# in C omlaag is C", snapPitch(61, C), 60);
check("C# in C omhoog is D", snapPitch(61, C, 1), 62);
check("F# in C: F of G", [snapPitch(66, C), snapPitch(66, C, 1)], [65, 67]);
check("E in C mineur: Eb of F", [snapPitch(64, K("C", "minor")), snapPitch(64, K("C", "minor"), 1)], [63, 65]);
check("B in F: Bb of C", [snapPitch(71, K("F")), snapPitch(71, K("F"), 1)], [70, 72]);
check("A in Bb blijft A", snapPitch(69, K("Bb")), 69);
check("G# in A mineur: G of A", [snapPitch(68, K("A", "minor")), snapPitch(68, K("A", "minor"), 1)], [67, 69]);
check("rand: 127 (G) in Ab blijft binnen", snapPitch(127, K("Ab"), 1), 127);

// Stappen in de ladder: C +1 = D, E +1 = F, B +1 = C, C -1 = B, C +7 = C een octaaf hoger,
// C# +1 = D (eerst de ladder in telt als stap), C# -1 = C, C# +2 = E, A mineur: A +2 = C.
check("stappen in C", [stepInKey(60, 1, C), stepInKey(64, 1, C), stepInKey(71, 1, C), stepInKey(60, -1, C), stepInKey(60, 7, C)], [62, 65, 72, 59, 72]);
check("stappen vanaf C# in C", [stepInKey(61, 1, C), stepInKey(61, -1, C), stepInKey(61, 2, C)], [62, 60, 64]);
check("stappen in A mineur", stepInKey(69, 2, K("A", "minor")), 72);

// Laddertonen tussen twee noten in C: C naar D 1, C naar G 4 (D E F G), G naar C -4, C naar C' 7.
check("laddertonen tussen", [scaleSteps(60, 62, C), scaleSteps(60, 67, C), scaleSteps(67, 60, C), scaleSteps(60, 72, C)], [1, 4, -4, 7]);
// Een drieklank C E G twee laddertonen omhoog is E G B (diatonisch, niet E G# B).
check("drieklank diatonisch omhoog", [60, 64, 67].map((p) => stepInKey(p, 2, C)), [64, 67, 71]);

// Toonsoort op een plek: A (4 maten, geen eigen toonsoort: C), B (4 maten, E mineur), C (2 maten).
const bars = (n: number) => Array.from({ length: n }, () => ({}));
const song = { key: C, sections: [{ bars: bars(4) }, { key: Em, bars: bars(4) }, { bars: bars(2) }] };
check("toonsoort per maat", [0, 3.99, 4, 7.9, 8, 9.5, 50, -1].map((b) => keyAtBar(song, b).tonic), ["C", "C", "E", "E", "C", "C", "C", "C"]);
const song2 = { key: C, sections: [{ bars: bars(4) }, { key: Em, bars: bars(4) }] };
check("na het eind: het laatste deel", keyAtBar(song2, 50), Em);

// Tel in een blok naar maat. 4/4: blok op maat 2, offset 1 maat, tel 6: kwartnoot 8 - 4 + 6 = 10, maat 2,5.
const four = new TimeMap({ bpm: 120 });
check("noot op de tijdlijn (4/4)", noteBar({ start: 2, offset: 1 }, 6, four), 2.5);
// 3/4: maat 2 begint op kwartnoot 6; 6 - 4 + 6 = 8 kwartnoten is maat 8/3.
const three = new TimeMap({ bpm: 120, meters: [{ bar: 0, num: 3, den: 4 }] });
check("noot op de tijdlijn (3/4)", Math.abs(noteBar({ start: 2, offset: 1 }, 6, three) - 8 / 3) < 1e-9, true);

// Stukken in een blok op maat 2 (inhoud begint op kwartnoot 8): A tot kwartnoot 16 (tel 8),
// B tot 32 (tel 24), daarna C.
check("stukken vanaf maat 2", keySegments(song, { start: 2 }, four), [
  { from: 0, to: 8, key: C },
  { from: 8, to: 24, key: Em },
  { from: 24, to: Infinity, key: C },
]);
// Blok op maat 5 (kwartnoot 20): B tot 32 (tel 12), dan C.
check("stukken vanaf maat 5", keySegments(song, { start: 5 }, four), [
  { from: 0, to: 12, key: Em },
  { from: 12, to: Infinity, key: C },
]);

// Noten naar de toonsoort in het blok op maat 2: tel 2 (C) F# wordt F; tel 9 (E mineur) F# blijft;
// tel 10 F wordt E; tel 25 (C) G# wordt G.
const segs = keySegments(song, { start: 2 }, four);
const n = (id: string, start: number, pitch: number) => ({ id, start, pitch, length: 1, vel: 100 });
check(
  "noten naar de toonsoort",
  fitToKey([n("a", 2, 66), n("b", 9, 66), n("c", 10, 65), n("d", 25, 68)], segs).map((x) => x.pitch),
  [65, 66, 64, 67],
);
check("alleen de gekozen noten", fitToKey([n("a", 2, 66), n("b", 3, 66)], segs, new Set(["b"])).map((x) => x.pitch), [66, 65]);

if (failures > 0) {
  console.log(`\n${failures} controle(s) mislukt (toonsoort).`);
  process.exit(1);
}
console.log("Toonsoort in de piano roll: alles klopt.");
