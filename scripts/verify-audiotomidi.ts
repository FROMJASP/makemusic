// Controles voor audio naar MIDI (docs/sampler.md, stap 3), met gemaakte signalen en met de hand verwachte noten.
// 120 bpm: een tel is 0,5 s, dus tellen = seconden × 2.

import { chordNotes, classifyHit, drumNotes, melodyNotes, toNotes } from "../src/lib/audioToMidi";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const toQ = (s: number) => Math.round(s * 2 * 1e6) / 1e6;

// Melodie: C4, stil, E4, G4 in stappen van 10 ms.
const hz = (f: number, n: number) => Array(n).fill(f);
const track = { hop: 0.01, hz: [...hz(261.63, 30), ...hz(0, 6), ...hz(329.63, 30), ...hz(392.0, 40)] };
const mel = melodyNotes(track, 1, toQ);
check("melodie: toonhoogtes", mel.map((n) => n.pitch), [60, 64, 67]);
check("melodie: begin en lengte in tellen", mel.map((n) => [n.start, n.length]), [[2, 0.6], [2.72, 0.6], [3.32, 0.8]]);

// Drums: kick (60 Hz, laag), snare (200 Hz met ruis), hi-hat (hoge ruis), elk 0,25 s, op 0, 0,5, 1,0 s.
const sr = 22050;
let seed = 1;
const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
const sig = new Float32Array(sr * 2);
const put = (at: number, f: (t: number, i: number) => number) => {
  for (let i = 0; i < sr / 4; i++) sig[Math.round(at * sr) + i] += f(i / sr, i);
};
let prev = 0;
put(0, (t) => Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t / 0.15) * 0.9);
put(0.5, (t) => (0.4 * Math.sin(2 * Math.PI * 200 * t) + 0.5 * noise()) * Math.exp(-t / 0.08));
put(1.0, (t) => { const n = noise(); const h = n - prev; prev = n; return 0.6 * h * Math.exp(-t / 0.03); });
put(1.5, (t) => Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t / 0.15) * 0.5);
const w = (a: number) => sig.subarray(Math.round(a * sr), Math.round((a + 0.03) * sr));
check("klasse per slag", [classifyHit(w(0), sr), classifyHit(w(0.5), sr), classifyHit(w(1.0), sr), classifyHit(w(1.5), sr)], ["kick", "snare", "hat", "kick"]);
const dr = drumNotes(sig, sr, [0, 0.5, 1.0, 1.5, 1.9], [1, 0.5, 0.25, 0.5, 1], 0, 1.8, toQ);
check("drums: GM-noten, tijden, aanslag", dr.map((n) => [n.pitch, n.start, n.vel]), [[36, 0, 127], [38, 1, 84], [42, 2, 62], [36, 3, 84]]);

// Akkoorden: C over twee stukken (wordt één), Am, G7, een onbekende naam valt weg, en een slash-akkoord.
const ch = chordNotes([
  { from: 0, to: 4, name: "C" },
  { from: 4, to: 8, name: "C" },
  { from: 8, to: 12, name: "Am" },
  { from: 12, to: 16, name: "G7" },
  { from: 16, to: 20, name: "xyz" },
  { from: 20, to: 24, name: "C/E" },
]);
const at = (q: number) => ch.filter((n) => n.start === q).map((n) => n.pitch);
check("C samen, bas C2, C3 E3 G3", [at(0), ch.find((n) => n.start === 0)?.length], [[36, 48, 52, 55], 8]);
check("Am", at(8), [45, 57, 60, 64]);
check("G7", at(12), [43, 55, 59, 62, 65]);
check("onbekend weg", at(16), []);
check("C/E: E in de bas", at(20), [40, 48, 52, 55]);

// Naar een blok: id's, binnen het blok, op volgorde.
let k = 0;
const notes = toNotes([{ pitch: 64, start: 3, length: 4, vel: 90.4 }, { pitch: 60, start: -0.5, length: 1, vel: 100 }], 4, () => `n${k++}`);
check("blok: ingekort en op volgorde", notes, [{ id: "n1", pitch: 60, start: 0, length: 0.5, vel: 100 }, { id: "n0", pitch: 64, start: 3, length: 1, vel: 90 }]);

if (failures) {
  console.log(`audio naar MIDI: ${failures} fout(en)`);
  process.exit(1);
}
console.log("audio naar MIDI: alle controles kloppen.");
