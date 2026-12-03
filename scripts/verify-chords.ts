/**
 * Akkoorden herkennen uit geluid: namen met de hand nagerekend, en de nauwkeurigheid gemeten op
 * testopnames die hier worden uitgerekend (additieve synth en de pluk-synth van pluckSynth.ts).
 * De akkoorden van elke reeks zijn met de hand uitgeschreven. Cijfers staan in docs/chords.md.
 *
 * Draaien met: pnpm verify:theory (of tsx scripts/verify-chords.ts)
 */

import { chordName, decode, detectChords, type DetectSegment } from "../src/lib/chordDetect";
import { parseChord, type Key } from "../src/lib/theory";
import { renderPluck } from "../src/lib/pluckSynth";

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

// Namen: grondtoon als pitch class, soort als index in CHORD_KINDS ("" m 7 maj7 m7 sus4 sus2 dim).
check("namen in C", [chordName(0, 0, C), chordName(9, 1, C), chordName(7, 2, C), chordName(5, 3, C), chordName(2, 4, C), chordName(11, 7, C), chordName(7, 5, C), chordName(2, 6, C)],
  ["C", "Am", "G7", "Fmaj7", "Dm7", "Bdim", "Gsus4", "Dsus2"]);
// Spelling volgt de toonsoort: Eb in Bb, D# in E, Gb in Db, Bbm in Eb mineur; C# buiten C.
check("spelling", [chordName(3, 0, K("Bb")), chordName(3, 1, K("E")), chordName(6, 0, K("Db")), chordName(10, 1, K("Eb", "minor")), chordName(1, 0, C)],
  ["Eb", "D#m", "Gb", "Bbm", "C#"]);
check("elke naam leest parseChord terug", ["C", "Am", "G7", "Fmaj7", "Dm7", "Bdim", "Gsus4", "Dsus2"].every((n) => parseChord(n) !== null), true);

// Beslissen op een zuiver chroma: C E G is C, A C E is Am, C E G Bb is C7, stil is niets.
const v = (...pcs: number[]) => Array.from({ length: 12 }, (_, i) => (pcs.includes(i) ? 1 : 0));
check("zuiver chroma", decode([
  { chroma: v(0, 4, 7), energy: 1 },
  { chroma: v(9, 0, 4), energy: 1 },
  { chroma: v(0, 4, 7, 10), energy: 1 },
  { chroma: v(0), energy: 0 },
], [C, C, C, C], { stay: 0.05 }), ["C", "Am", "C7", ""]);

// ------------------------------------------------------------------ testopnames
const SR = 44100;
const freq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Tonen van een akkoordnaam: grondtoon in de bas (octaaf 2), de rest boven C4. */
function voicing(name: string): number[] {
  const c = parseChord(name)!;
  const bass = 36 + c.root;
  const up = c.intervals.map((i) => 60 + ((c.root + i) % 12));
  return [bass, bass + 12, ...up];
}

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

/** Additief: harmonischen 1 tot 8 (1/h), korte aanzet, wat ruis. `late` verschuift elke wissel (s). */
function additive(chords: string[], dur: number, late = 0): Float32Array {
  const out = new Float32Array(Math.ceil(chords.length * dur * SR));
  chords.forEach((name, i) => {
    const t0 = Math.max(0, i * dur + (i ? late * (rnd() * 2 - 1) : 0));
    const t1 = (i + 1) * dur;
    const a = Math.floor(t0 * SR);
    const b = Math.min(out.length, Math.floor(t1 * SR));
    for (const m of voicing(name)) {
      const f = freq(m);
      for (let h = 1; h <= 8; h++) {
        if (f * h > 10000) break;
        const w = (2 * Math.PI * f * h) / SR;
        const amp = 0.04 / h;
        for (let s = a; s < b; s++) {
          const t = (s - a) / SR;
          const env = Math.min(1, t / 0.01) * (0.6 + 0.4 * Math.exp(-t * 3));
          out[s] += amp * env * Math.sin(w * (s - a));
        }
      }
    }
  });
  for (let s = 0; s < out.length; s++) out[s] += (rnd() * 2 - 1) * 0.003;
  return out;
}

/** Gitaar met de pluk-synth: elke tel een aanslag, snaren 12 ms na elkaar, laagste eerst. */
function plucked(chords: string[], dur: number, beat: number): Float32Array {
  const out = new Float32Array(Math.ceil(chords.length * dur * SR) + SR * 2);
  chords.forEach((name, i) => {
    const notes = voicing(name).slice(1).map((m) => m - 12); // gitaarligging: bas op octaaf 3
    for (let t = i * dur; t < (i + 1) * dur - 1e-9; t += beat) {
      notes.forEach((m, k) => {
        const x = renderPluck(freq(m), SR, 1.5);
        const at = Math.floor((t + k * 0.012) * SR);
        const end = Math.min(x.length, Math.floor(((i + 1) * dur - t) * SR));
        for (let s = 0; s < end && at + s < out.length; s++) out[at + s] += 0.25 * x[s];
      });
    }
  });
  return out;
}

const segs = (n: number, dur: number, key: Key | ((i: number) => Key)): DetectSegment[] =>
  Array.from({ length: n }, (_, i) => ({ from: i * dur, to: (i + 1) * dur, key: typeof key === "function" ? key(i) : key }));

function score(name: string, got: string[], want: string[]) {
  const ok = got.filter((g, i) => g === want[i]).length;
  const pct = (100 * ok) / want.length;
  const wrong = got.map((g, i) => (g === want[i] ? null : `${i}:${want[i]}→${g || "-"}`)).filter(Boolean);
  console.log(`  ${name.padEnd(40)} ${String(ok).padStart(3)}/${String(want.length).padEnd(3)} ${pct.toFixed(1).padStart(5)}%${wrong.length ? `  ${wrong.slice(0, 6).join(" ")}` : ""}`);
  return pct;
}

// Reeks 1 (C majeur, per maat van 2 s): alle soorten, ook Bdim en sus.
const r1 = ["C", "Am", "F", "G7", "Cmaj7", "Dm7", "Em", "G", "Fmaj7", "Bdim", "Am7", "Gsus4", "G", "C", "Dsus2", "C"];
// Reeks 2 (Eb majeur, mollen): Eb Cm Ab Bb7 Fm7 Abmaj7 Gm Bb.
const r2 = ["Eb", "Cm", "Ab", "Bb7", "Fm7", "Abmaj7", "Gm", "Bb", "Eb", "Ab", "Fm", "Bb7"];
// Reeks 3 (E mineur, per tel van 0,5 s, wissel om de twee tellen; B7 ligt buiten de ladder).
const r3bars = ["Em", "C", "G", "D", "Am", "B7", "Em", "Em", "C", "D", "G", "B7", "Em", "Am", "B7", "Em"];
const r3 = r3bars.flatMap((c) => [c, c]);
// Reeks 4: twee delen, eerst A majeur dan F majeur (toonsoort per deel).
const r4 = ["A", "F#m", "D", "E7", "A", "Bm7", "E", "A", "F", "Dm", "Bb", "C7", "F", "Gm7", "C", "F"];
const k4 = (i: number) => (i < 8 ? K("A") : K("F"));

console.log("Akkoorden herkennen, nauwkeurigheid:");
const results: number[] = [];
results.push(score("additief, C majeur, per maat", detectChords(additive(r1, 2), SR, segs(r1.length, 2, C)), r1));
results.push(score("additief, Eb majeur, per maat", detectChords(additive(r2, 2), SR, segs(r2.length, 2, K("Eb"))), r2));
results.push(score("additief, E mineur, per tel", detectChords(additive(r3, 0.5), SR, segs(r3.length, 0.5, K("E", "minor")), { stay: 0.8 }), r3));
results.push(score("additief, twee toonsoorten, per maat", detectChords(additive(r4, 2), SR, segs(r4.length, 2, k4)), r4));
results.push(score("additief, wissels tot 60 ms te laat/vroeg", detectChords(additive(r1, 2, 0.06), SR, segs(r1.length, 2, C)), r1));
results.push(score("pluk, C majeur, per maat", detectChords(plucked(r1, 2, 0.5), SR, segs(r1.length, 2, C)), r1));
results.push(score("pluk, Eb majeur, per maat", detectChords(plucked(r2, 2, 0.5), SR, segs(r2.length, 2, K("Eb"))), r2));
results.push(score("pluk, E mineur, per tel", detectChords(plucked(r3, 0.5, 0.5), SR, segs(r3.length, 0.5, K("E", "minor")), { stay: 0.8 }), r3));
results.push(score("pluk, twee toonsoorten, per maat", detectChords(plucked(r4, 2, 0.5), SR, segs(r4.length, 2, k4)), r4));
// Controlereeks waarop niet is afgestemd: G majeur en D mineur, 100 bpm (maat 2,4 s), andere
// klank (harmonischen 1/h^1,5) en ligging (drieklank op octaaf 3, grondtoon op octaaf 2).
const h1 = ["G", "Em7", "Cmaj7", "D7", "Bm", "C", "Am7", "D", "G", "Gsus2", "C", "Dsus4", "D", "Em", "C", "G"];
const h2 = ["Dm", "Bb", "C", "Am", "Gm7", "A7", "Dm", "F", "C", "Bbmaj7", "Edim", "A7"];
function soft(chords: string[], dur: number): Float32Array {
  const out = new Float32Array(Math.ceil(chords.length * dur * SR));
  chords.forEach((name, i) => {
    const c = parseChord(name)!;
    const ms = [36 + c.root, ...c.intervals.map((x) => 48 + ((c.root + x) % 12) + (((c.root + x) % 12) < 5 ? 12 : 0))];
    const a = Math.floor(i * dur * SR);
    const b = Math.floor((i + 1) * dur * SR);
    for (const m of ms) {
      for (let h = 1; h <= 10; h++) {
        const w = (2 * Math.PI * freq(m) * h) / SR;
        const amp = 0.05 / Math.pow(h, 1.5);
        for (let s = a; s < b; s++) out[s] += amp * Math.exp(-((s - a) / SR) * 0.8) * Math.sin(w * (s - a));
      }
    }
  });
  return out;
}
console.log("Controlereeks (niet op afgestemd):");
const hold: number[] = [];
hold.push(score("zacht, G majeur, per maat", detectChords(soft(h1, 2.4), SR, segs(h1.length, 2.4, K("G"))), h1));
hold.push(score("zacht, D mineur, per maat", detectChords(soft(h2, 2.4), SR, segs(h2.length, 2.4, K("D", "minor"))), h2));
hold.push(score("pluk, G majeur, per maat", detectChords(plucked(h1, 2.4, 0.6), SR, segs(h1.length, 2.4, K("G"))), h1));
hold.push(score("pluk, D mineur, per maat", detectChords(plucked(h2, 2.4, 0.6), SR, segs(h2.length, 2.4, K("D", "minor"))), h2));
console.log(`  gemiddeld controlereeks ${(hold.reduce((a, b) => a + b, 0) / hold.length).toFixed(1)}%`);
check("controlereeks minstens 70%", hold.every((p) => p >= 70), true);

// Stilte ertussen: geen akkoord.
const gap = additive(["C", "C", "G", "G"], 2);
gap.fill(0, 2 * SR, 4 * SR);
check("stilte is geen akkoord", detectChords(gap, SR, segs(4, 2, C)), ["C", "", "G", "G"]);

const avg = results.reduce((a, b) => a + b, 0) / results.length;
console.log(`  gemiddeld eerste reeksen ${avg.toFixed(1)}%`);
check("elke reeks minstens 85%", results.every((p) => p >= 85), true);

if (failures > 0) {
  console.log(`\n${failures} controle(s) mislukt (akkoorden herkennen).`);
  process.exit(1);
}
console.log("Akkoorden herkennen: alles klopt.");
