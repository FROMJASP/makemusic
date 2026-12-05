// Controles voor het stemapparaat (src/lib/tuner.ts, 5-12-2026). Gemaakte tonen met boventonen en een zwakke grondtoon
// (zoals een snaar), op 48 en 44,1 kHz, met en zonder ruis. De verwachte frequenties staan hier met de hand uitgeschreven
// (gelijkzwevend, A4 = 440 Hz), niet uitgerekend met de code die getest wordt.
import { detectTone, noteName, absCents, ToneTracker, HOLD_MS, IN_TUNE } from "../src/lib/tuner";

let failures = 0;
const ok = (c: boolean, m: string) => {
  if (!c) failures++;
  console.log(`${c ? "OK  " : "FOUT"} ${m}`);
};

// Vast zaad: elke run dezelfde fases en ruis.
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

function tone(freq: number, sr: number, n: number, opts: { weakFundamental?: boolean; noise?: number; offset?: number } = {}) {
  const amps = opts.weakFundamental ? [0.2, 1, 0.7, 0.5, 0.3, 0.2] : [1, 0.5, 0.3, 0.2];
  const phases = amps.map(() => rnd() * 2 * Math.PI);
  const out = new Float32Array(n);
  const off = opts.offset ?? 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let h = 0; h < amps.length; h++) {
      const f = freq * (h + 1);
      if (f < sr / 2) v += amps[h] * Math.sin(2 * Math.PI * f * ((i + off) / sr) + phases[h]);
    }
    out[i] = 0.2 * v + (opts.noise ? (rnd() * 2 - 1) * opts.noise : 0);
  }
  return out;
}

// Met de hand: naam, midi en frequentie (Hz, gelijkzwevend op 440).
const CASES: [string, number, number][] = [
  ["B0", 23, 30.8677],
  ["E1", 28, 41.2034],
  ["A1", 33, 55.0],
  ["D2", 38, 73.4162],
  ["E2", 40, 82.4069],
  ["A2", 45, 110.0],
  ["G3", 55, 195.9977],
  ["B3", 59, 246.9417],
  ["E4", 64, 329.6276],
  ["A4", 69, 440.0],
  ["C6", 84, 1046.5023],
];

for (const sr of [48000, 44100]) {
  for (const [name, midi, f] of CASES) {
    for (const weak of [false, true]) {
      for (const noise of [0, 0.02]) {
        const t = detectTone(tone(f, sr, 8192, { weakFundamental: weak, noise }), sr);
        const c = t ? 1200 * Math.log2(t.freq / f) : NaN;
        // Eén meting, zonder middelen. Met ruis (23 dB onder de toon) een cent; B0 heeft maar vijf perioden in het venster.
        const limit = noise ? 1 : midi < 28 ? 0.5 : 0.2;
        ok(!!t && Math.abs(c) < limit, `${name} ${sr} Hz${weak ? ", zwakke grondtoon" : ""}${noise ? ", ruis" : ""}: ${t ? t.freq.toFixed(3) : "niets"} Hz (${c.toFixed(3)} cent, grens ${limit})`);
      }
    }
  }
}

// Een toon 10 cent te hoog: 110 * 2^(10/1200) = 110,6369 Hz (met de hand).
{
  const t = detectTone(tone(110.6369, 48000, 8192, { weakFundamental: true }), 48000);
  ok(!!t && Math.abs(absCents(t.freq) - (4500 + 10)) < 0.2, `A2 + 10 cent: ${t?.freq.toFixed(3)} Hz`);
}
// Stilte en ruis: niets.
ok(detectTone(new Float32Array(8192), 48000) === null, "stilte geeft niets");
ok(detectTone(tone(110, 48000, 8192).map((x) => x * 0.005), 48000) === null, "heel zacht (onder de drempel) geeft niets");
{
  const n = new Float32Array(8192).map(() => (rnd() * 2 - 1) * 0.3);
  const t = detectTone(n, 48000);
  ok(t === null || t.clarity < 0.75, `witte ruis: geen duidelijke toon (${t ? t.clarity.toFixed(2) : "niets"})`);
}

// Namen, met de hand.
const nm = (m: number, fl = false) => { const x = noteName(m, fl); return `${x.letter}${x.acc}${x.octave}`; };
ok(nm(69) === "A4", "69 is A4");
ok(nm(61) === "C♯4" && nm(61, true) === "D♭4", "61 is C♯4 of D♭4");
ok(nm(23) === "B0", "23 is B0");
ok(nm(70, true) === "B♭4", "70 met mollen is B♭4");
ok(Math.abs(absCents(415.3047) - 6800) < 0.01, "G♯4 = 415,3047 Hz is 6800 cent");
ok(Math.abs(absCents(432, 432) - 6900) < 1e-9, "A = 432 met referentie 432 is A4");

// De weergave rustig: een losse meting een octaaf hoger telt niet.
{
  const tr = new ToneTracker(440);
  const E2 = { freq: 82.4069, clarity: 0.95, level: 0.1 };
  let r = null;
  for (let i = 0; i < 4; i++) r = tr.feed(E2, i * 50);
  ok(r?.midi === 40 && Math.abs(r.cents) < 0.01 && r.inTune, `E2 gestemd (${r?.midi}, ${r?.cents.toFixed(2)} cent)`);
  r = tr.feed({ freq: 164.8138, clarity: 0.95, level: 0.1 }, 200);
  ok(r?.midi === 40, `een losse meting een octaaf hoger: blijft E2 (${r?.midi})`);
  r = tr.feed(E2, 250);
  ok(r?.midi === 40, "daarna weer E2");
  // Een andere noot (F2 = 87,3071 Hz) pas na twee metingen.
  const F2 = { freq: 87.3071, clarity: 0.95, level: 0.1 };
  r = tr.feed(F2, 300);
  ok(r?.midi === 40, `eerste meting van F2: nog E2 (${r?.midi})`);
  r = tr.feed(F2, 350);
  ok(r?.midi === 41, `tweede meting: F2 (${r?.midi})`);
  // Stilte: de laatste blijft HOLD_MS staan, daarna niets.
  r = tr.feed(null, 350 + HOLD_MS - 10);
  ok(r?.midi === 41 && r.held, "stilte: de laatste noot blijft even staan");
  r = tr.feed(null, 350 + HOLD_MS + 10);
  ok(r === null, "na de wachttijd: niets");
}
// 5 cent te laag (82,4069 * 2^(-5/1200) = 82,1694 Hz) is niet gestemd, 1 cent wel.
{
  const tr = new ToneTracker(440);
  let r = null;
  for (let i = 0; i < 6; i++) r = tr.feed({ freq: 82.1694, clarity: 0.95, level: 0.1 }, i * 50);
  ok(r !== null && Math.abs(r.cents + 5) < 0.05 && !r.inTune, `E2 - 5 cent: ${r?.cents.toFixed(2)}, niet gestemd`);
  ok(IN_TUNE === 2, "gestemd is binnen 2 cent");
}

// Rekentijd: een venster van 8192 monsters bij 48 kHz moet ruim binnen een beeld passen.
{
  const buf = tone(30.8677, 48000, 8192, { weakFundamental: true });
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) detectTone(buf, 48000);
  const ms = (performance.now() - t0) / 20;
  ok(ms < 8, `rekentijd per meting ${ms.toFixed(2)} ms (B0, 48 kHz)`);
}

console.log(failures ? `${failures} FOUT` : "stemapparaat: alles klopt");
if (failures) process.exit(1);
