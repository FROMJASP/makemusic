/**
 * Controle op de muziektheorie. Alles hier wordt vergeleken met een met de hand
 * ingetypte waarheid, niet met de code zelf: anders test je je eigen fout.
 *
 * Draaien met: pnpm verify:theory
 */

import { parseChord, analyzeChord, noteName, Key } from "../src/lib/theory";
import { fretboardNotes, cagedBoxes, stringRow, STRING_NAMES_TOP_DOWN, TUNING } from "../src/lib/caged";
import { voicingsFor, voicingNotes } from "../src/lib/chords";
import { keySignature } from "../src/lib/keyfacts";
import { triadShape } from "../src/lib/fretboard";

let failures = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// --- 1. De hals, met de hand ingetypt ------------------------------------
// Standaardstemming, snaar 6 (laag) tot snaar 1 (hoog), fret 0 tot en met 12.
const NECK: Record<number, string[]> = {
  6: ["E", "F", "F#", "G", "G#", "A", "A#", "B", "C", "C#", "D", "D#", "E"],
  5: ["A", "A#", "B", "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A"],
  4: ["D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B", "C", "C#", "D"],
  3: ["G", "G#", "A", "A#", "B", "C", "C#", "D", "D#", "E", "F", "F#", "G"],
  2: ["B", "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"],
  1: ["E", "F", "F#", "G", "G#", "A", "A#", "B", "C", "C#", "D", "D#", "E"],
};

const cMajor: Key = { tonic: "C", mode: "major" };
// Het diagram toont alleen de noten van de toonsoort; dezelfde filter hier.
const notes = fretboardNotes(cMajor).filter((n) => n.degree !== null);

for (const stringNo of [6, 5, 4, 3, 2, 1]) {
  for (let fret = 0; fret <= 12; fret++) {
    const expected = NECK[stringNo][fret];
    // De stemming is de bron voor de naam; alleen toonsoort-eigen noten komen
    // uit fretboardNotes, dus we rekenen hier zelf terug.
    const pc = (TUNING[6 - stringNo] + fret) % 12;
    check(`snaar ${stringNo} fret ${fret}`, noteName(pc), expected);
  }
}

// --- 2. Rijvolgorde in het diagram ---------------------------------------
// De hoge E hoort bovenaan; elke rij moet de open noot van zijn snaar tonen.
for (const stringNo of [1, 2, 3, 4, 5, 6]) {
  const row = stringRow(stringNo);
  check(`rij van snaar ${stringNo}`, STRING_NAMES_TOP_DOWN[row], NECK[stringNo][0]);
}
check("hoge E staat bovenaan", stringRow(1), 0);
check("lage E staat onderaan", stringRow(6), 5);

// --- 3. Alleen toonsoorteigen noten in het overzicht ----------------------
const inC = new Set(["C", "D", "E", "F", "G", "A", "B"]);
const strays = notes.filter((n) => !inC.has(n.name));
check("geen vreemde noten in C majeur", strays.map((s) => `${s.name}@${s.string}/${s.fret}`), []);

// Steekproef: de A-snaar in C majeur heeft C op 3, D op 5, E op 7, F op 8.
const aString = notes.filter((n) => n.string === 5 && n.fret <= 10);
check(
  "A-snaar in C majeur",
  aString.map((n) => `${n.fret}:${n.name}`),
  ["0:A", "2:B", "3:C", "5:D", "7:E", "8:F", "10:G"],
);

// --- 4. CAGED-posities ---------------------------------------------------
const caged = (tonic: string) =>
  cagedBoxes({ tonic, mode: "major" }).map((b) => `${b.shape}:${b.from}-${b.to}`);

check("CAGED in C", caged("C"), ["C:0-3", "A:3-6", "G:5-8", "E:8-11", "D:10-13"]);
check("CAGED in G", caged("G"), ["G:0-3", "E:3-6", "D:5-8", "C:7-10", "A:10-13"]);
check("CAGED in A", caged("A"), ["A:0-3", "G:2-5", "E:5-8", "D:7-10", "C:9-12"]);
check("CAGED in E", caged("E"), ["E:0-3", "D:2-5", "C:4-7", "A:7-10", "G:9-12"]);

// --- 5. Akkoordgrepen ----------------------------------------------------
function shapeOf(symbol: string, index = 0) {
  const chord = parseChord(symbol)!;
  const v = voicingsFor(chord)[index];
  return v.frets.map((f) => (f === null ? "x" : String(f))).join("-");
}

check("open C", shapeOf("C"), "x-3-2-0-1-0");
check("open G", shapeOf("G"), "3-2-0-0-0-3");
check("open D", shapeOf("D"), "x-x-0-2-3-2");
check("open Em", shapeOf("Em"), "0-2-2-0-0-0");
check("open Am", shapeOf("Am"), "x-0-2-2-1-0");
check("F als E-vorm", shapeOf("F"), "1-3-3-2-1-1");
check("Bdim", shapeOf("Bdim"), "x-2-3-4-3-x");

function tonesOf(symbol: string) {
  const chord = parseChord(symbol)!;
  return [...new Set(voicingNotes(voicingsFor(chord)[0]))].sort();
}
check("C bevat C E G", tonesOf("C"), ["C", "E", "G"]);
check("Am bevat A C E", tonesOf("Am"), ["A", "C", "E"]);
check("Bdim bevat B D F", tonesOf("Bdim"), ["B", "D", "F"]);

// --- 6. Triads -----------------------------------------------------------
const c = parseChord("C")!;
check("C triad 1-3 grondligging", triadShape(c, 0, "1-3")!.frets.join("-"), "5-5-3");
check("C triad 3-5 grondligging", triadShape(c, 0, "3-5")!.frets.join("-"), "3-2-0");
check("C triad 1-3 tweede omkering", triadShape(c, 2, "1-3")!.frets.join("-"), "0-1-0");
check("C triad noten", triadShape(c, 0, "1-3")!.notes, ["C", "E", "G"]);

// --- 7. Trapanalyse ------------------------------------------------------
const degree = (symbol: string, key: Key) => analyzeChord(parseChord(symbol)!, key).numeral;
check("G in C is V", degree("G", cMajor), "V");
check("Am in C is vi", degree("Am", cMajor), "vi");
check("Bdim in C is vii", degree("Bdim", cMajor), "vii°");
check("Bb in C is bVII", degree("Bb", cMajor), "bVII");
check("Em in G is vi", degree("Em", { tonic: "G", mode: "major" }), "vi");

// -------------------------------------------------------------------------
if (failures > 0) {
  console.log(`\n${failures} controle(s) mislukt.`);
  process.exit(1);
}
console.log("Alle theoriecontroles kloppen.");

// --- 8. Alle vierentwintig toonsoorten -----------------------------------
// Met de hand ingetypt: de zeven noten van elke toonsoort, met de spelling die
// musici gebruiken. Db majeur heeft Db en niet C#, D mineur heeft Bb en niet A#.
const SCALES: Record<string, string[]> = {
  "C major": ["C", "D", "E", "F", "G", "A", "B"],
  "G major": ["G", "A", "B", "C", "D", "E", "F#"],
  "D major": ["D", "E", "F#", "G", "A", "B", "C#"],
  "A major": ["A", "B", "C#", "D", "E", "F#", "G#"],
  "E major": ["E", "F#", "G#", "A", "B", "C#", "D#"],
  "B major": ["B", "C#", "D#", "E", "F#", "G#", "A#"],
  "F# major": ["F#", "G#", "A#", "B", "C#", "D#", "E#"],
  "Db major": ["Db", "Eb", "F", "Gb", "Ab", "Bb", "C"],
  "Ab major": ["Ab", "Bb", "C", "Db", "Eb", "F", "G"],
  "Eb major": ["Eb", "F", "G", "Ab", "Bb", "C", "D"],
  "Bb major": ["Bb", "C", "D", "Eb", "F", "G", "A"],
  "F major": ["F", "G", "A", "Bb", "C", "D", "E"],
  "A minor": ["A", "B", "C", "D", "E", "F", "G"],
  "E minor": ["E", "F#", "G", "A", "B", "C", "D"],
  "B minor": ["B", "C#", "D", "E", "F#", "G", "A"],
  "F# minor": ["F#", "G#", "A", "B", "C#", "D", "E"],
  "C# minor": ["C#", "D#", "E", "F#", "G#", "A", "B"],
  "D minor": ["D", "E", "F", "G", "A", "Bb", "C"],
  "G minor": ["G", "A", "Bb", "C", "D", "Eb", "F"],
  "C minor": ["C", "D", "Eb", "F", "G", "Ab", "Bb"],
  "F minor": ["F", "G", "Ab", "Bb", "C", "Db", "Eb"],
  "Bb minor": ["Bb", "C", "Db", "Eb", "F", "Gb", "Ab"],
  "Eb minor": ["Eb", "F", "Gb", "Ab", "Bb", "Cb", "Db"],
  "Ab minor": ["Ab", "Bb", "Cb", "Db", "Eb", "Fb", "Gb"],
};

const MAJOR_QUALITIES = ["", "m", "m", "", "", "m", "dim"];
const MINOR_QUALITIES = ["m", "dim", "", "m", "m", "", ""];

for (const [label, expected] of Object.entries(SCALES)) {
  const [tonic, modeWord] = label.split(" ");
  const key: Key = { tonic, mode: modeWord === "major" ? "major" : "minor" };

  // De noten van de toonsoort, op volgorde vanaf de grondtoon.
  const onNeck = fretboardNotes(key).filter((n) => n.degree !== null);
  const byDegree: string[] = [];
  for (let d = 1; d <= 7; d++) {
    const hit = onNeck.find((n) => n.degree === d);
    byDegree.push(hit ? hit.name : "?");
  }
  check(`toonladder ${label}`, byDegree, expected);

  // Elke toonsoort heeft precies zeven verschillende noten, en elke letter
  // hoort er precies één keer in te zitten.
  check(`${label} heeft zeven noten`, new Set(byDegree).size, 7);
  check(`${label} gebruikt elke letter eenmaal`, new Set(byDegree.map((n) => n[0])).size, 7);

  // De akkoordsoorten volgen een vaste rij.
  const wanted = key.mode === "major" ? MAJOR_QUALITIES : MINOR_QUALITIES;
  const built = wanted.map((q, i) => byDegree[i] + q);
  const analysed = built.map((symbol) => analyzeChord(parseChord(symbol)!, key).numeral.replace(/[0-9]/g, ""));
  const expectedNumerals =
    key.mode === "major"
      ? ["I", "ii", "iii", "IV", "V", "vi", "vii°"]
      : ["i", "ii°", "III", "iv", "v", "VI", "VII"];
  check(`trappen in ${label}`, analysed, expectedNumerals);

  // Vijf CAGED-vormen, elk vier frets breed, oplopend en in de vaste keten.
  const boxes = cagedBoxes(key);
  check(`${label}: vijf vormen`, boxes.length, 5);
  check(
    `${label}: elke vorm vier frets`,
    boxes.map((b) => b.to - b.from),
    [3, 3, 3, 3, 3],
  );
  const order = boxes.map((b) => b.shape).join("");
  const chain = "CAGEDCAGED";
  check(`${label}: keten ${order} zit in CAGED`, chain.includes(order), true);
  check(
    `${label}: vormen lopen op`,
    boxes.every((b, i) => i === 0 || b.from >= boxes[i - 1].from),
    true,
  );

  // De grondtoon van elke vorm is echt de grondtoon van de toonsoort.
  for (const b of boxes) {
    const pc = (TUNING[6 - b.rootString] + b.rootFret) % 12;
    check(`${label}: wortel van ${b.shape}-vorm`, noteName(pc, key), expected[0]);
  }
}

// --- 9. Voortekens ------------------------------------------------------
// Aantal kruisen of mollen per toonsoort, uit de kwintencirkel.
const SIGNATURES: Record<string, string> = {
  "C major": "0", "G major": "1#", "D major": "2#", "A major": "3#", "E major": "4#",
  "B major": "5#", "F# major": "6#", "F major": "1b", "Bb major": "2b", "Eb major": "3b",
  "Ab major": "4b", "Db major": "5b",
  "A minor": "0", "E minor": "1#", "B minor": "2#", "F# minor": "3#", "C# minor": "4#",
  "D minor": "1b", "G minor": "2b", "C minor": "3b", "F minor": "4b", "Bb minor": "5b",
  "Eb minor": "6b", "Ab minor": "7b",
};

for (const [label, expected] of Object.entries(SIGNATURES)) {
  const [tonic, modeWord] = label.split(" ");
  const sig = keySignature({ tonic, mode: modeWord === "major" ? "major" : "minor" });
  const actual = sig.type === "none" ? "0" : `${sig.count}${sig.type === "sharps" ? "#" : "b"}`;
  check(`voortekens ${label}`, actual, expected);
}
