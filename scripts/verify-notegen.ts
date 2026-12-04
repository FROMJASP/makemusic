// Controles voor de generators en transforms van de piano roll (src/lib/noteGen.ts). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { applyGenerated, connectNotes, degreeRoot, euclid, genParam, genRhythm, genSeed, genStacks, recombineNotes } from "../src/lib/noteGen";
import type { Note } from "../src/lib/midi";
import { inKey } from "../src/lib/keySnap";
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
let k = 0;
const id = () => `g${k++}`;
const N = (i: string, pitch: number, start: number, length: number, vel = 100): Note => ({ id: i, pitch, start, length, vel });
const C: Key = { tonic: "C", mode: "major" };
const Am: Key = { tonic: "A", mode: "minor" };
const inC = () => C;
const x = (b: boolean[]) => b.map((v) => (v ? "x" : ".")).join("");

// ---------------------------------------------------------------- parameters
check("grenzen en standaard", [genParam("rhythm", { pulses: 99 }, "pulses"), genParam("rhythm", {}, "steps"), genParam("seed", { density: Number.NaN }, "density")], [32, 16, 60]);

// ---------------------------------------------------------------- euclid
check("euclid: drie over acht (tresillo)", x(euclid(8, 3)), "x..x..x.");
check("euclid: vier over zestien", x(euclid(16, 4)), "x...x...x...x...");
check("euclid: vijf over zestien, gaten 4 3 3 3 3", x(euclid(16, 5)), "x...x..x..x..x..");
check("euclid: een stap gedraaid", x(euclid(8, 3, 1)), ".x..x..x");
check("euclid: niets en alles", [x(euclid(4, 0)), x(euclid(4, 9))], ["....", "xxxx"]);

// ---------------------------------------------------------------- rhythm
// Achtsten, drie over acht: 0, 1,5 en 3; de eerste slag van de ronde 100, de rest 80. Twee rondes in acht tellen.
const r = genRhythm(0, 8, { pitch: 36, step: 1, steps: 8, pulses: 3, gate: 100, vel: 100, accent: 20 }, id);
check("rhythm: plek, lengte, aanslag", r.map((n) => [n.pitch, n.start, n.length, n.vel]), [[36, 0, 0.5, 100], [36, 1.5, 0.5, 80], [36, 3, 0.5, 80], [36, 4, 0.5, 100], [36, 5.5, 0.5, 80], [36, 7, 0.5, 80]]);
check("rhythm: gate 50% en het eind van het bereik", genRhythm(0, 1.2, { pitch: 60, step: 1, steps: 2, pulses: 2, gate: 50 }, id).map((n) => [n.start, Math.round(n.length * 1e6) / 1e6]), [[0, 0.25], [0.5, 0.25], [1, 0.2]]);

// ---------------------------------------------------------------- seed
const sp = { low: 60, range: 12, step: 2, density: 100, inKey: 1, vel: 100, seed: 7 };
const s1 = genSeed(0, 4, sp, inC, id);
const s2 = genSeed(0, 4, sp, inC, id);
check("seed: elke keer hetzelfde", JSON.stringify(s1.map((n) => [n.pitch, n.start, n.vel])) === JSON.stringify(s2.map((n) => [n.pitch, n.start, n.vel])), true);
check("seed: dichtheid 100% is elke zestiende", s1.length, 16);
check("seed: binnen het bereik en in C", s1.every((n) => n.pitch >= 60 && n.pitch <= 72 && inKey(n.pitch, C)), true);
check("seed: een andere seed geeft iets anders", JSON.stringify(genSeed(0, 4, { ...sp, seed: 8 }, inC, id).map((n) => n.pitch)) !== JSON.stringify(s1.map((n) => n.pitch)), true);
const sparse = genSeed(0, 64, { ...sp, density: 25 }, inC, id).length;
check("seed: dichtheid 25% geeft ongeveer een kwart (256 stappen)", sparse > 40 && sparse < 90, true);

// ---------------------------------------------------------------- stacks
check("degreeRoot: V in C vanaf C3 is G3, VI in a mineur is F3", [degreeRoot(5, C, 48), degreeRoot(6, Am, 48), degreeRoot(1, C, 49)], [55, 53, 60]);
const chords = (l: Note[]) => [...new Set(l.map((n) => n.start))].map((t) => [t, l.filter((n) => n.start === t).map((n) => n.pitch).sort((a, b) => a - b)]);
check(
  "stacks: I V vi IV in grondligging, een maat per akkoord",
  chords(genStacks(0, 16, { prog: 0, len: 1, kind: 0, root: 48, inv: 0 }, inC, id)),
  [[0, [48, 52, 55]], [4, [55, 59, 62]], [8, [57, 60, 64]], [12, [53, 57, 60]]],
);
// Stemvoering: G als B D G, Am als C E A, F als C F A (steeds het dichtst bij het vorige akkoord).
check(
  "stacks: met omkeringen",
  chords(genStacks(0, 16, { prog: 0, len: 1, kind: 0, root: 48, inv: 1 }, inC, id)),
  [[0, [48, 52, 55]], [4, [47, 50, 55]], [8, [48, 52, 57]], [12, [48, 53, 57]]],
);
check("stacks: septiemen, halve maat", chords(genStacks(0, 2, { prog: 3, len: 0, kind: 1, root: 48, inv: 0 }, inC, id)), [[0, [50, 53, 57, 60]]]);

// ---------------------------------------------------------------- toepassen
const base = [N("a", 60, 0, 1), N("b", 36, 1, 0.5), N("c", 36, 5, 0.5)];
check(
  "applyGenerated: Rhythm vervangt alleen zijn eigen toon binnen het bereik",
  applyGenerated(base, [N("m", 36, 0.5, 0.5)], 0, 4, true, 36).map((n) => n.id),
  ["a", "m", "c"],
);
check("applyGenerated: erbij", applyGenerated(base, [N("m", 36, 0.5, 0.5)], 0, 4, false).map((n) => n.id), ["a", "m", "b", "c"]);

// ---------------------------------------------------------------- connect
const up = connectNotes([N("a", 60, 0, 1), N("b", 67, 3, 1)], new Set(["a", "b"]), 0.5, inC, id);
check("connect: omhoog in C, nooit tot op de volgende noot", up.notes.map((n) => [n.pitch, n.start, n.vel]), [[60, 0, 100], [62, 1, 85], [64, 1.5, 85], [65, 2, 85], [65, 2.5, 85], [67, 3, 100]]);
check("connect: de nieuwe noten zijn gekozen", up.ids.length, 6);
check("connect: omlaag", connectNotes([N("a", 67, 0, 1), N("b", 60, 2, 1)], new Set(["a", "b"]), 0.5, inC, id).notes.map((n) => n.pitch), [67, 65, 64, 60]);
check("connect: dezelfde toon wordt een wisselnoot", connectNotes([N("a", 60, 0, 1), N("b", 60, 2, 1)], new Set(["a", "b"]), 0.5, inC, id).notes.map((n) => n.pitch), [60, 62, 60, 60]);
check("connect: akkoorden volgen de bovenste toon", connectNotes([N("a", 60, 0, 1), N("e", 64, 0, 1), N("b", 67, 2, 1)], new Set(["a", "e", "b"]), 1, inC, id).notes.map((n) => [n.pitch, n.start]), [[60, 0], [64, 0], [65, 1], [67, 2]]);

// ---------------------------------------------------------------- recombine
const mel = [N("a", 60, 0, 1, 90), N("b", 64, 1, 1, 70), N("c", 67, 2, 1, 50)];
const all = new Set(["a", "b", "c"]);
check("recombine: draaien, ritme en aanslag blijven", recombineNotes(mel, all, "rotate").map((n) => [n.pitch, n.start, n.vel]), [[64, 0, 90], [67, 1, 70], [60, 2, 50]]);
check("recombine: omkeren", recombineNotes(mel, all, "reverse").map((n) => n.pitch), [67, 64, 60]);
const sh = recombineNotes(mel, all, "shuffle", 3).map((n) => n.pitch);
check("recombine: schudden is een herschikking en vast", [[...sh].sort((a, b) => a - b), JSON.stringify(sh) === JSON.stringify(recombineNotes(mel, all, "shuffle", 3).map((n) => n.pitch))], [[60, 64, 67], true]);
check("recombine: een noot alleen blijft", recombineNotes(mel, new Set(["a"]), "rotate").map((n) => n.pitch), [60, 64, 67]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt.`);
  process.exit(1);
}
console.log("generators en transforms: alle controles kloppen.");
