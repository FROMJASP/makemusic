// Controles voor de toonhoogtecorrectie (docs/pitchcorrect.md), de browserkant (src/lib/tuneFx.ts). Dezelfde proeven als
// de motortests in engine/src/fx/tune.rs; dat motor en export gelijk klinken controleert verify:parity (variant tune).

import { tuneCore } from "../src/lib/tuneFx";

let failures = 0;
function check(name: string, ok: boolean, info = "") {
  if (!ok) {
    failures++;
    console.log(`FOUT  ${name} ${info}`);
  }
}
const SR = 48000;
const { TuneCore, targetNote } = tuneCore();

check("C# plus 40 cent in C majeur naar D", targetNote(61.4, 0, 1) === 62);
check("chromatisch naar C#", targetNote(61.4, 0, 0) === 61);
check("A mineur: 67,6 naar G", targetNote(67.6, 9, 2) === 67);

/** Gemiddelde toonhoogte met dezelfde meting. */
function pitchOf(x: Float64Array): number {
  const t = new TuneCore(SR);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < x.length; i++) {
    t.ana[t.anaPos] = x[i];
    t.anaPos = (t.anaPos + 1) % 2048;
    if (i > 512 + t.maxTau && i % 256 === 0) {
      const p = t.detect();
      if (p !== null) {
        sum += SR / p;
        n++;
      }
    }
  }
  return sum / n;
}
function run(freq: number, key: number, scale: number, speed: number, amount: number): Float64Array {
  const t = new TuneCore(SR);
  const out = new Float64Array(SR * 2);
  for (let i = 0; i < out.length; i++) {
    const v = 0.4 * Math.sin((2 * Math.PI * freq * i) / SR);
    out[i] = t.tick(v, v, key, scale, speed, amount)[0];
  }
  return out;
}
const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

const sine = new Float64Array(SR).map((_, i) => Math.sin((2 * Math.PI * 220 * i) / SR));
check("meting 220 Hz", Math.abs(pitchOf(sine) - 220) < 0.5, String(pitchOf(sine)));
const sharp = 440 * Math.pow(2, 0.3 / 12);
const fixed = pitchOf(run(sharp, 0, 0, 0, 100).subarray(SR));
check("30 cent te hoog wordt A", Math.abs(cents(fixed, 440)) < 5, cents(fixed, 440).toFixed(1));
const raw = pitchOf(run(sharp, 0, 0, 0, 0).subarray(SR));
check("amount 0 laat hem staan", Math.abs(cents(raw, 440) - 30) < 5, cents(raw, 440).toFixed(1));
const half = pitchOf(run(440 * Math.pow(2, 0.4 / 12), 0, 0, 0, 50).subarray(SR));
check("half corrigeren", Math.abs(cents(half, 440) - 20) < 5, cents(half, 440).toFixed(1));
const t = new TuneCore(SR);
let silent = true;
for (let i = 0; i < SR; i++) {
  const [a, b] = t.tick(0, 0, 0, 0, 20, 100);
  if (a !== 0 || b !== 0) silent = false;
}
check("stilte blijft stilte", silent);
check("geen rare waarden", run(97, 3, 1, 50, 100).every((v) => Number.isFinite(v) && Math.abs(v) < 1));

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (toonhoogtecorrectie).`);
  process.exit(1);
}
console.log("Toonhoogtecorrectie: alle controles kloppen.");
