// Saturatie en distortie (docs/saturate.md): de rekensom van satFx.ts (dezelfde als engine/src/fx/satfx.rs) tegen
// waarden die met de hand zijn uitgerekend. npx tsx scripts/verify-satfx.ts
import { satCore, SAT_LATENCY } from "../src/lib/satFx";
import { powDb, powerSpectrum } from "../src/lib/spectrum";

let failures = 0;
function near(name: string, actual: number, expected: number, tol = 1e-9) {
  const ok = Math.abs(actual - expected) <= tol;
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${actual}${ok ? "" : ` (verwacht ${expected})`}`);
}
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}
const { SatCore } = satCore();
const SR = 48000;
const TAPE = 0, TUBE = 1, HARD = 2;
// Parameters: mode, drive (dB), tone (Hz; 20000 is uit), output (dB), mix (%).
function run(n: number, input: (i: number) => number, p: [number, number, number, number, number], sr = SR) {
  const fx = new SatCore(sr);
  const l = new Float64Array(n);
  const r = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = fx.tick(input(i), input(i), ...p);
    l[i] = o[0];
    r[i] = o[1];
  }
  return { l, r };
}

check("vertraging: 48 monsters (twee FIR's van 193 tikken, elk 96 hoge monsters, op 4x)", SAT_LATENCY, 48);
// Gelijkstroom 0,5 zonder drive door tape: tanh(0,5) = 0,46211715726000974 (de filters laten een constante precies door).
near("tape: tanh(0,5)", run(400, () => 0.5, [TAPE, 0, 20000, 0, 100]).l[399], 0.46211715726000974, 1e-12);
// Uitgang -6,0206 dB is de helft.
near("uitgang -6,0206 dB: de helft", run(400, () => 0.5, [TAPE, 0, 20000, -6.020599913279624, 100]).l[399], 0.46211715726000974 / 2, 1e-12);
// Harde clip: 0,5 maal 12 dB (3,98) is boven 1, dus precies 1.
near("harde clip: 1", run(400, () => 0.5, [HARD, 12, 20000, 0, 100]).l[399], 1, 1e-12);
// Harde clip onder de grens: 0,2 zonder drive blijft 0,2.
near("harde clip onder 1: onveranderd", run(400, () => 0.2, [HARD, 0, 20000, 0, 100]).l[399], 0.2, 1e-12);
// Mix 0: alleen het droge signaal, even ver vertraagd als het natte.
{
  const { l } = run(60, (i) => (i === 0 ? 1 : 0), [TAPE, 0, 20000, 0, 0]);
  check("mix 0: de impuls op monster 48", [l[48], l.reduce((a, v, i) => a + (i === 48 ? 0 : Math.abs(v)), 0)], [1, 0]);
}
// Nat: een kleine impuls (tanh is daar recht) heeft zijn top ook op 48.
{
  const { l } = run(120, (i) => (i === 0 ? 1e-4 : 0), [TAPE, 0, 20000, 0, 100]);
  let at = 0;
  for (let i = 0; i < l.length; i++) if (Math.abs(l[i]) > Math.abs(l[at])) at = i;
  check("nat: top op monster 48", at, 48);
  near("nat: de som van de impulsrespons is 1 (een constante komt precies door)", l.reduce((a, v) => a + v, 0) / 1e-4, 1, 1e-6);
}
// Tape en harde clip zijn oneven: een omgekeerde ingang geeft een omgekeerde uitgang.
for (const [name, mode] of [["tape", TAPE], ["harde clip", HARD]] as const) {
  const s = (i: number) => 0.7 * Math.sin((2 * Math.PI * 440 * i) / SR);
  const a = run(2000, s, [mode, 18, 20000, 0, 100]).l;
  const b = run(2000, (i) => -s(i), [mode, 18, 20000, 0, 100]).l;
  near(`${name}: oneven`, a.reduce((m, v, i) => Math.max(m, Math.abs(v + b[i])), 0), 0, 1e-14);
}
// Buis: asymmetrisch (tanh(v + 0,25) - tanh(0,25)), de toppen zijn ongelijk; gelijkstroom zakt weg door de hoogdoorlaat
// van 10 Hz (na 2 s is e^(-2 pi 10 2) zo goed als 0).
{
  const s = (i: number) => 0.7 * Math.sin((2 * Math.PI * 440 * i) / SR);
  const { l } = run(SR, s, [TUBE, 12, 20000, 0, 100]);
  let hi = 0;
  let lo = 0;
  for (let i = SR / 2; i < SR; i++) {
    hi = Math.max(hi, l[i]);
    lo = Math.min(lo, l[i]);
  }
  check("buis: toppen ongelijk", Math.abs(hi + lo) > 0.01, true);
  near("buis: gelijkstroom weg", run(2 * SR, () => 0.5, [TUBE, 0, 20000, 0, 100]).l[2 * SR - 1], 0, 1e-4);
}
// Tone: een pool, y = (1 - a) x + a y1 met a = e^(-2 pi tone / sr). Bij frequentie f:
// |H| = (1 - a) / wortel(1 - 2 a cos(w) + a^2), w = 2 pi f / sr. 10 kHz door tone 1 kHz (tape bijna recht bij 0,01).
{
  const a = Math.exp((-2 * Math.PI * 1000) / SR);
  const w = (2 * Math.PI * 10000) / SR;
  const want = (1 - a) / Math.sqrt(1 - 2 * a * Math.cos(w) + a * a);
  const { l } = run(SR / 2, (i) => 0.01 * Math.sin(w * i), [TAPE, 0, 1000, 0, 100]);
  let peak = 0;
  for (let i = SR / 4; i < SR / 2; i++) peak = Math.max(peak, Math.abs(l[i]));
  near("tone 1 kHz op 10 kHz zoals de formule", peak / 0.01, want, 0.01 * want);
}
// Doorlaat: 18 kHz komt (bijna recht, kleine amplitude) door met hooguit 0,1 dB verlies.
{
  const { l } = run(SR / 2, (i) => 0.001 * Math.sin((2 * Math.PI * 18000 * i) / SR), [TAPE, 0, 20000, 0, 100]);
  let peak = 0;
  for (let i = SR / 4; i < SR / 2; i++) peak = Math.max(peak, Math.abs(l[i]));
  check("18 kHz: hooguit 0,1 dB zachter", 20 * Math.log10(peak / 0.001) > -0.1, true);
}
// Oversampling: 15 kHz met 12 dB drive door tape maakt een derde harmonische op 45 kHz. Zonder oversampling zou die
// terugvallen op 48 - 45 = 3 kHz; met 4x valt hij in de sperband. Op 3 kHz hooguit -70 dB onder de grondtoon.
{
  const n = 8192;
  const bin15 = 2560; // 2560 * 48000 / 8192 = 15000 Hz
  const bin3 = 512; // 512 * 48000 / 8192 = 3000 Hz
  const { l } = run(n + 2000, (i) => 0.5 * Math.sin((2 * Math.PI * bin15 * i) / n), [TAPE, 12, 20000, 0, 100]);
  const p = powerSpectrum(l.subarray(2000));
  const rel = powDb(p[bin3]) - powDb(p[bin15]);
  check("oversampling: 3 kHz (teruggevallen 45 kHz) onder -70 dB", rel < -70, true);
  console.log(`     (gemeten ${rel.toFixed(1)} dB)`);
}

if (failures) {
  console.log(`\nSaturatie: ${failures} fout(en)`);
  process.exit(1);
}
console.log("Saturatie: alle controles kloppen.");
