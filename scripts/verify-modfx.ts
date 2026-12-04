// Chorus, flanger, phaser, tremolo en auto filter (docs/modfx.md): de rekensom van modFx.ts (dezelfde als engine/src/fx/modfx.rs) tegen
// waarden die met de hand zijn uitgerekend. npx tsx scripts/verify-modfx.ts
import { modCore } from "../src/lib/modFx";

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
const round = (v: number) => Math.round(v * 1e9) / 1e9;
const { ModDelay, ModPhaser, ModTrem, ModFilter, lfoWave } = modCore();

// Een impuls door een vertraging; per monster [links, rechts]. Parameters na l en r zoals tick ze wil.
function run(fx: { tick(l: number, r: number, ...p: number[]): number[] }, n: number, p: number[], input = (i: number) => (i === 0 ? 1 : 0)) {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const o = fx.tick(input(i), input(i), ...p);
    out.push([round(o[0]), round(o[1])]);
  }
  return out;
}

// Chorus zonder diepte, 10 ms bij 1000 Hz: de impuls komt precies 10 monsters later terug. Mix 100: alleen nat.
// (rate, depth, delay, feedback, mix)
let o = run(new ModDelay(1000), 12, [0, 0, 10, 0, 100]);
check("chorus 10 ms, mix 100: impuls op 10", o.map(([l]) => l), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
// Mix 50: de helft droog op 0, de helft nat op 10.
o = run(new ModDelay(1000), 12, [0, 0, 10, 0, 50]);
check("chorus mix 50: 0,5 op 0 en op 10", [o[0][0], o[10][0], o[5][0]], [0.5, 0.5, 0]);
// 2,5 ms: tussen twee monsters in, half op 2 en half op 3.
o = run(new ModDelay(1000), 5, [0, 0, 2.5, 0, 100]);
check("chorus 2,5 monsters: 0,5 op 2 en 3", o.map(([l]) => l), [0, 0, 0.5, 0.5, 0]);
// De LFO: zonder snelheid staat hij op fase 0. Links sin(0) = 0, dus delay + depth / 2 = 5 + 1 = 6 ms; rechts een kwart
// periode verder, sin = 1, dus 5 + 2 = 7 ms.
o = run(new ModDelay(1000), 9, [0, 2, 5, 0, 100]);
check("LFO: links op 6, rechts op 7", [o.findIndex(([l]) => l === 1), o.findIndex(([, r]) => r === 1)], [6, 7]);
// De fase loopt: na 1000 / 4 = 250 monsters bij 1 Hz staat links op sin = 1 (7 ms) en rechts op sin(pi) = 0 (6 ms).
{
  const fx = new ModDelay(1000);
  for (let i = 0; i < 250; i++) fx.tick(0, 0, 1, 2, 5, 0, 100);
  const sh = run(fx, 9, [0, 2, 5, 0, 100]);
  check("LFO na een kwart periode: links 7, rechts 6", [sh.findIndex(([l]) => l === 1), sh.findIndex(([, r]) => r === 1)], [7, 6]);
}
// Flanger: 2 ms bij 1000 Hz, terugkoppeling 50%: 1 op 2, 0,5 op 4, 0,25 op 6. Negatief: het teken wisselt.
o = run(new ModDelay(1000), 8, [0, 0, 2, 50, 100]);
check("flanger: 1, 0,5, 0,25", o.map(([l]) => l), [0, 0, 1, 0, 0.5, 0, 0.25, 0]);
o = run(new ModDelay(1000), 8, [0, 0, 2, -50, 100]);
check("flanger -50%: 1, -0,5, 0,25", [o[2][0], o[4][0], o[6][0]], [1, -0.5, 0.25]);
// Terugkoppeling begrensd op 95%.
o = run(new ModDelay(1000), 6, [0, 0, 2, 200, 100]);
check("flanger: hooguit 95%", o[4][0], 0.95);

// Phaser: een allpass van de eerste orde laat gelijkstroom door (H(1) = (a + 1) / (1 + a) = 1).
{
  const fx = new ModPhaser(48000);
  let last: number[] = [0, 0];
  for (let i = 0; i < 48000; i++) last = fx.tick(1, 1, 0, 0, 800, 0, 4, 100);
  near("phaser: gelijkstroom komt door", last[0], 1, 1e-9);
}
// Twee trappen op hun eigen frequentie draaien elk 90 graden, samen 180: met mix 50 doven droog en nat elkaar uit.
// Bij een andere frequentie f is elke trap -2 atan(r), r = tan(pi f / sr) / tan(pi f0 / sr); de som met mix 50 is
// 0,5 |1 + e^(-4 i atan r)| = |cos(2 atan r)| = (1 - r^2) / (1 + r^2).
function amp(f: number, f0: number, stages: number, mix: number) {
  const sr = 48000;
  const fx = new ModPhaser(sr);
  let peak = 0;
  for (let i = 0; i < sr; i++) {
    const o = fx.tick(Math.sin((2 * Math.PI * f * i) / sr), 0, 0, 0, f0, 0, stages, mix);
    if (i > sr / 2) peak = Math.max(peak, Math.abs(o[0]));
  }
  return peak;
}
near("phaser: 1 kHz in een notch op 1 kHz", amp(1000, 1000, 2, 50), 0, 1e-6);
const r = Math.tan((Math.PI * 100) / 48000) / Math.tan((Math.PI * 1000) / 48000);
near("phaser: 100 Hz bij een notch op 1 kHz", amp(100, 1000, 2, 50), (1 - r * r) / (1 + r * r), 1e-3);
// De zwaai: depth 100% met de LFO op fase 0 (links sin 0) geeft freq zelf; rechts (sin 1) twee octaven hoger. Een sinus
// van 4 kHz valt dus rechts in de notch en links niet.
{
  const sr = 48000;
  const fx = new ModPhaser(sr);
  let pl = 0;
  let pr = 0;
  for (let i = 0; i < sr; i++) {
    const v = Math.sin((2 * Math.PI * 4000 * i) / sr);
    const o = fx.tick(v, v, 0, 100, 1000, 0, 2, 50);
    if (i > sr / 2) {
      pl = Math.max(pl, Math.abs(o[0]));
      pr = Math.max(pr, Math.abs(o[1]));
    }
  }
  near("phaser: rechts 4 kHz in de notch", pr, 0, 1e-6);
  const rl = Math.tan((Math.PI * 4000) / sr) / Math.tan((Math.PI * 1000) / sr);
  near("phaser: links 4 kHz zoals de formule", pl, Math.abs((1 - rl * rl) / (1 + rl * rl)), 1e-3);
}
// Trappen worden afgerond (half van nul af: 2,5 wordt 3) en begrensd op 2 tot 8. Op 12 kHz bij 48 kHz is tan(pi / 4) = 1,
// dus a = 0 en elke trap precies een monster vertraging: n trappen leggen de impuls op monster n.
{
  const one = (stages: number) => {
    const fx = new ModPhaser(48000);
    const out: number[] = [];
    for (let i = 0; i < 4; i++) out.push(fx.tick(i === 0 ? 1 : 0, 0, 0, 0, 12000, 0, stages, 100)[0]);
    return out.map(round);
  };
  check("trappen 2,5 rekent als 3", one(2.5), [0, 0, 0, 1]);
  check("trappen 20 rekent als 8 (nog niets na 4)", one(20), [0, 0, 0, 0]);
  check("trappen 0 rekent als 2", one(0), [0, 0, 1, 0]);
}

// Tremolo (rate, depth, shape, spread). De LFO: sinus, driehoek (0 op 0, 1 op een kwart, -1 op driekwart, recht ertussen)
// en een zachte blokgolf tanh(4 sin) / tanh(4) (1 op een kwart).
check("driehoek op 0, 1/8, 1/4, 1/2, 3/4, 7/8", [0, 0.125, 0.25, 0.5, 0.75, 0.875].map((p) => round(lfoWave(p, 1))), [0, 0.5, 1, 0, -1, -0.5]);
near("blok op een kwart: 1", lfoWave(0.25, 2), 1, 1e-12);
near("blok op 1/12: tanh(2) / tanh(4)", lfoWave(1 / 12, 2), Math.tanh(2) / Math.tanh(4), 1e-12);
check("vorm 1,6 rekent als blok (afgerond)", lfoWave(0.25, 1.6) === lfoWave(0.25, 2), true);
// Fase 0, sinus: u = 0,5. Depth 100: 1 - 1 * 0,5 = 0,5; depth 50: 1 - 0,5 * 0,5 = 0,75. Rechts 90 graden voor: sin = 1, u = 1,
// versterking 1.
check("tremolo fase 0: links 0,5, rechts (90 graden) 1", new ModTrem(1000).tick(1, 1, 0, 100, 0, 90).map(round), [0.5, 1]);
check("tremolo depth 50: 0,75", round(new ModTrem(1000).tick(1, 1, 0, 50, 0, 0)[0]), 0.75);
// Na 250 monsters op 1 Hz bij 1000 Hz staat de fase op een kwart (u = 1, alles door), na 750 op driekwart (u = 0, stil).
{
  const t = new ModTrem(1000);
  for (let i = 0; i < 250; i++) t.tick(0, 0, 1, 100, 0, 0);
  const q = round(t.tick(1, 1, 0, 100, 0, 0)[0]);
  const t2 = new ModTrem(1000);
  for (let i = 0; i < 750; i++) t2.tick(0, 0, 1, 100, 0, 0);
  check("tremolo na een kwart 1, na driekwart 0", [q, round(t2.tick(1, 1, 0, 100, 0, 0)[0])], [1, 0]);
}
// Spread 180 met sinus en depth 100 is autopan: links u, rechts 1 - u, samen altijd 1.
{
  const t = new ModTrem(48000);
  let worst = 0;
  for (let i = 0; i < 48000; i++) {
    const [l, r] = t.tick(1, 1, 3, 100, 0, 180);
    worst = Math.max(worst, Math.abs(l + r - 1));
  }
  near("autopan: links + rechts = 1", worst, 0, 1e-12);
}

// Auto filter (type, freq, depth, rate, q, spread, mix): een TPT state-variable filter, bilineair met voorvervorming. Met
// W = tan(pi f / sr) / tan(pi fc / sr) en k = 1 / Q: |laag| = 1 / N, |hoog| = W^2 / N, |band| = k W / N, met
// N = wortel((1 - W^2)^2 + (k W)^2). Op fc zelf (W = 1): laag en hoog Q, band 1.
function filt(f: number, p: number[], sr = 48000) {
  const fx = new ModFilter(sr);
  let pl = 0, pr = 0;
  for (let i = 0; i < sr; i++) {
    const v = Math.sin((2 * Math.PI * f * i) / sr);
    const o = fx.tick(v, v, ...p);
    if (i > sr / 2) {
      pl = Math.max(pl, Math.abs(o[0]));
      pr = Math.max(pr, Math.abs(o[1]));
    }
  }
  return [pl, pr];
}
const mag = (f: number, fc: number, q: number, sr = 48000) => {
  const W = Math.tan((Math.PI * f) / sr) / Math.tan((Math.PI * fc) / sr);
  const k = 1 / q;
  const N = Math.sqrt((1 - W * W) ** 2 + (k * W) ** 2);
  return { lp: 1 / N, hp: (W * W) / N, bp: (k * W) / N };
};
{
  const fx = new ModFilter(48000);
  let o: number[] = [0, 0];
  for (let i = 0; i < 48000; i++) o = fx.tick(1, 1, 0, 1000, 0, 0, 0.7071, 0, 100);
  near("laag: gelijkstroom komt door", o[0], 1, 1e-9);
  const hp = new ModFilter(48000);
  for (let i = 0; i < 48000; i++) o = hp.tick(1, 1, 1, 1000, 0, 0, 0.7071, 0, 100);
  near("hoog: gelijkstroom weg", o[0], 0, 1e-9);
}
near("laag op fc met Q 2: 2", filt(1000, [0, 1000, 0, 0, 2, 0, 100])[0], 2, 2e-3);
near("hoog op fc met Q 2: 2", filt(1000, [1, 1000, 0, 0, 2, 0, 100])[0], 2, 2e-3);
near("band op fc: 1", filt(1000, [2, 1000, 0, 0, 2, 0, 100])[0], 1, 1e-3);
near("laag 4 kHz bij fc 1 kHz (Q 0,7071) zoals de formule", filt(4000, [0, 1000, 0, 0, 0.7071, 0, 100])[0], mag(4000, 1000, 0.7071).lp, 1e-3);
near("hoog 250 Hz bij fc 1 kHz zoals de formule", filt(250, [1, 1000, 0, 0, 0.7071, 0, 100])[0], mag(250, 1000, 0.7071).hp, 1e-3);
// De zwaai: depth 1 octaaf, snelheid 0, fase 0. Links sin 0: fc = 1 kHz; rechts 90 graden voor, sin 1: fc = 2 kHz. Een
// sinus van 2 kHz door de banddoorlaat: rechts op de top (1), links zoals de formule bij fc 1 kHz.
{
  const [l, r] = filt(2000, [2, 1000, 1, 0, 2, 90, 100]);
  near("zwaai: rechts 2 kHz op de top", r, 1, 1e-3);
  near("zwaai: links zoals de formule bij 1 kHz", l, mag(2000, 1000, 2).bp, 1e-3);
}
// Mix 0: precies het droge signaal.
check("filter mix 0: droog", new ModFilter(48000).tick(0.3, -0.2, 0, 500, 2, 1, 4, 0, 0).map(round), [0.3, -0.2]);

if (failures) {
  console.log(`\nModulatie-effecten: ${failures} fout(en)`);
  process.exit(1);
}
console.log("Modulatie-effecten: alle controles kloppen.");
