// Controles voor de sampler (docs/sampler.md): opschonen, de spec voor de motor, noot naar stukje, stukjes uit
// aanslagen. Het rekenen van het geluid zelf staat in de motortests (sampler::) en verify:parity (variant sampler).

import { cleanSampler, newSampler, noteName, samplerSpec, sliceOf, slicesFrom } from "../src/lib/sampler";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

check("nieuw", newSampler("t1", "Kick"), { type: "sampler", take: "t1", name: "Kick", mode: "classic", root: 60 });
check("zonder take", cleanSampler({ type: "sampler", mode: "classic" }), null);
check("ander type", cleanSampler({ type: "synth", take: "x" }), null);
check("grenzen", cleanSampler({ type: "sampler", take: "t", mode: "boom", root: 200, start: -3, end: 2, loop: { on: 1, start: 1.5, end: 1 }, adsr: { a: -1, d: 99999, s: 2, r: "x" }, filter: { cutoff: 5, res: 3 }, gain: 99, slices: [0.5, "x", 0.1, 0.5, -1] }), {
  type: "sampler", take: "t", mode: "classic", root: 127, end: 2, loop: { on: true, start: 1.5, end: 1.5 }, adsr: { a: 0, d: 20000, s: 1, r: 120 }, filter: { cutoff: 20, res: 1 }, gain: 24, slices: [0.1, 0.5],
});
// De motor krijgt seconden (ADSR in ms wordt seconden) en standaarden waar niets staat.
check("spec standaard", samplerSpec(newSampler("t1")), { type: "sampler", takeId: "t1", mode: "classic", root: 60, start: 0, end: 0, loopOn: false, loopStart: 0, loopEnd: 0, attack: 0.005, decay: 0.2, sustain: 1, release: 0.12, cutoff: 20000, res: 0, gainDb: 0, slices: [] });
check("spec ingevuld", samplerSpec({ type: "sampler", take: "t", mode: "slice", start: 0.5, end: 2, loop: { on: true, start: 1, end: 1.5 }, adsr: { a: 20, d: 300, s: 0.5, r: 1000 }, filter: { cutoff: 800, res: 0.2 }, gain: -6, slices: [0.5, 1] }), { type: "sampler", takeId: "t", mode: "slice", root: 60, start: 0.5, end: 2, loopOn: true, loopStart: 1, loopEnd: 1.5, attack: 0.02, decay: 0.3, sustain: 0.5, release: 1, cutoff: 800, res: 0.2, gainDb: -6, slices: [0.5, 1] });
check("noot naar stukje", [sliceOf(36, 4), sliceOf(39, 4), sliceOf(40, 4), sliceOf(35, 4), sliceOf(37.4, 4)], [0, 3, null, null, 1]);
check("noot-namen", [noteName(60), noteName(36), noteName(61), noteName(0)], ["C4", "C2", "C#4", "C-1"]);
// Stukjes: de sterkste aanslagen binnen het stuk, minstens 50 ms uit elkaar, het begin altijd erbij.
const t = [0.02, 0.5, 0.52, 1.0, 1.7, 2.5];
const s = [9, 5, 8, 2, 7, 9];
check("stukjes", slicesFrom(t, s, 0, 2), [0, 0.52, 1, 1.7]);
check("hoogstens", slicesFrom(t, s, 0, 2, 2), [0, 0.52]);
check("vanaf start", slicesFrom(t, s, 0.6, 3), [0.6, 1, 1.7, 2.5]);

if (failures) {
  console.log(`sampler: ${failures} fout(en)`);
  process.exit(1);
}
console.log("sampler: alle controles kloppen.");
