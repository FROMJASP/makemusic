// Controles voor de EQ met acht banden (src/lib/eq.ts, docs/eq.md). Draait in `pnpm verify:theory`.
// Alle verwachte waarden met de hand uitgerekend, nooit overgenomen van wat de code geeft.

import { newEffect } from "../src/lib/effects";
import { EQ_DEFAULT, bandParams, cutResonanceDb, eqResponseDb, eqStages, isOldEq, upgradeEq, upgradeEqParams } from "../src/lib/eq";
import type { SongData } from "../src/lib/song";
import { fallTo, gonioPoint, holdPeaks, smooth } from "../src/lib/analyzer";
import { correlation, logCurve, powDb, powerSpectrum, stereoWidth } from "../src/lib/spectrum";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
function near(name: string, actual: number, expected: number, tol: number) {
  if (!(Math.abs(actual - expected) <= tol)) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${expected} (±${tol})\n      gekregen: ${actual}`);
  }
}

// Een vlakke EQ: alle banden uit, behalve wat de controle aanzet.
const flat = (): Record<string, number> => {
  const p: Record<string, number> = { out: 0 };
  EQ_DEFAULT.forEach((b, i) => Object.assign(p, bandParams(i + 1, { ...b, on: false })));
  return p;
};
const with1 = (p: Record<string, number>) => ({ ...flat(), b1on: 1, ...p });

// Standaard: acht banden, cut en high cut uit, alles op 0 dB, dus overal 0 dB.
check("standaard heeft 49 parameters", Object.keys(newEffect("eq").params).length, 49);
near("standaard vlak op 1 kHz", eqResponseDb(newEffect("eq").params, 1000), 0, 1e-9);

// Klok: op zijn frequentie precies zijn gain (RBJ: |H(w0)| = A²).
near("klok +6 op 1 kHz", eqResponseDb(with1({ b1type: 0, b1freq: 1000, b1gain: 6, b1q: 1 }), 1000), 6, 1e-6);
near("klok -9 op 250 Hz", eqResponseDb(with1({ b1type: 0, b1freq: 250, b1gain: -9, b1q: 3 }), 250), -9, 1e-6);
// Planken: op hun knik de helft van de gain (RBJ met S = 1: |H(w0)| = A).
near("lage plank +12 op 100 Hz: 6 dB", eqResponseDb(with1({ b1type: 1, b1freq: 100, b1gain: 12 }), 100), 6, 1e-6);
near("hoge plank -8 op 5 kHz: -4 dB", eqResponseDb(with1({ b1type: 2, b1freq: 5000, b1gain: -8 }), 5000), -4, 1e-6);
// Ver ervan de hele gain: een lage plank +12 op 100 Hz geeft op 10 Hz bijna 12, op 10 kHz bijna 0.
near("lage plank ver eronder", eqResponseDb(with1({ b1type: 1, b1freq: 100, b1gain: 12 }), 10), 12, 0.1);
near("lage plank ver erboven", eqResponseDb(with1({ b1type: 1, b1freq: 100, b1gain: 12 }), 10000), 0, 0.1);

// Notch: op zijn frequentie (bijna) niets, een octaaf hoger met Q 8 analoog |3| / √(9 + (2/8)²) = 0,99655 → -0,030 dB.
check("notch op 1 kHz diep", eqResponseDb(with1({ b1type: 5, b1freq: 1000, b1q: 8 }), 1000) < -80, true);
near("notch een octaaf hoger", eqResponseDb(with1({ b1type: 5, b1freq: 1000, b1q: 8 }), 2000), -0.03, 0.01);

// Butterworth: op de kantelfrequentie altijd -3,0103 dB (het product van de Q's is 1/√2), elke orde.
for (const slope of [12, 24, 36, 48]) {
  near(`high cut ${slope} op fc`, eqResponseDb(with1({ b1type: 4, b1freq: 1000, b1q: Math.SQRT1_2, b1slope: slope }), 1000), -3.0103, 1e-3);
  near(`low cut ${slope} op fc`, eqResponseDb(with1({ b1type: 3, b1freq: 1000, b1q: Math.SQRT1_2, b1slope: slope }), 1000), -3.0103, 1e-3);
}
// Een octaaf voorbij fc: analoog -10·log10(1 + 2^(2n)): 12 dB -12,30, 24 dB -24,08, 48 dB -48,16 (warping op 48 kHz klein).
near("high cut 12 een octaaf erboven", eqResponseDb(with1({ b1type: 4, b1freq: 1000, b1q: Math.SQRT1_2, b1slope: 12 }), 2000), -12.3, 0.3);
near("high cut 24 een octaaf erboven", eqResponseDb(with1({ b1type: 4, b1freq: 1000, b1q: Math.SQRT1_2, b1slope: 24 }), 2000), -24.08, 0.3);
near("low cut 48 een octaaf eronder", eqResponseDb(with1({ b1type: 3, b1freq: 1000, b1q: Math.SQRT1_2, b1slope: 48 }), 500), -48.16, 0.3);
// Resonantie: Q 2 op een cut van 12 dB geeft op fc +6,02 dB (|H(w0)| = Q).
near("low cut 12 met Q 2 op fc", eqResponseDb(with1({ b1type: 3, b1freq: 200, b1q: 2, b1slope: 12 }), 200), 6.0206, 1e-3);
// Trappen: orde 4 (24 dB) is Q 0,5412 en 1,3066 als dB (Chromium neemt de Q van een cut in dB).
near("trap 1 van 24 dB", cutResonanceDb(Math.SQRT1_2, 0, 2), 20 * Math.log10(0.541196), 1e-4);
near("trap 2 van 24 dB", cutResonanceDb(Math.SQRT1_2, 1, 2), 20 * Math.log10(1.306563), 1e-4);
check("trappen: 48 dB is vier biquads", eqStages(with1({ b1type: 3, b1slope: 48 })).length, 4);
check("trappen: uit telt niet", eqStages(flat()).length, 0);

// De uitgang telt overal mee.
near("uitgang -2 dB", eqResponseDb({ ...flat(), out: -2 }, 3000), -2, 1e-9);
// Banden tellen op: klok +6 op 1 kHz en klok +6 op 1 kHz is 12.
near("twee banden tellen op", eqResponseDb({ ...flat(), ...bandParams(1, { on: true, type: "bell", freq: 1000, gain: 6, q: 1, slope: 12 }), ...bandParams(5, { on: true, type: "bell", freq: 1000, gain: 6, q: 1, slope: 12 }) }, 1000), 12, 1e-6);

// Omzetten van de EQ met drie banden: precies de oude klank (verify:parity bewijst dat met de afdrukken).
const old = { low: 4, mid: -3, midFreq: 800, high: 5, lowCut: 80 };
check("oud herkend", [isOldEq(old), isOldEq(newEffect("eq").params), isOldEq({ ...old, b1type: 3 })], [true, false, false]);
const up = upgradeEqParams(old);
const band = (n: number) => ["on", "type", "freq", "gain", "q", "slope"].map((k) => up[`b${n}${k}`]);
check("band 1: low cut 80 Hz, 12 dB, 1 dB resonantie", band(1), [1, 3, 80, 0, 10 ** (1 / 20), 12]);
check("band 2: lage plank 120 Hz +4", band(2), [1, 1, 120, 4, 1, 12]);
check("band 3: klok 800 Hz -3, Q 0,9", band(3), [1, 0, 800, -3, 0.9, 12]);
check("band 4: hoge plank 8 kHz +5", band(4), [1, 2, 8000, 5, 1, 12]);
check("band 5 tot 8 uit, uitgang 0", [up.b5on, up.b6on, up.b7on, up.b8on, up.out], [0, 0, 0, 0, 0]);
// Lege oude EQ: de standaard van toen (lowCut 20, midFreq 1000).
check("oude standaard", [upgradeEqParams({ low: 0 }).b1freq, upgradeEqParams({ low: 0 }).b3freq], [20, 1000]);

// Een heel project: inserts, master, region-effecten en de andere A/B-stand, plus automation en modulatoren hernoemd.
const song = {
  bpm: 120,
  key: { tonic: "C", mode: "major" },
  sections: [],
  tracks: [
    {
      id: "t", name: "T", channel: 0, armed: false,
      inserts: [{ id: "e1", type: "eq", params: { ...old }, ab: { on: "a", other: { params: { high: -2 } } } }, { id: "c1", type: "comp", params: { threshold: -20 } }],
      automation: { "fx:e1:midFreq": [{ at: 0, v: 500 }], "fx:e1:high": [{ at: 1, v: 2 }], "fx:c1:threshold": [{ at: 0, v: -10 }] },
      mods: [{ id: "m", target: "fx:e1:low", kind: "lfo", rate: 1, depth: 3 }],
    },
  ],
  regions: { t: [{ id: "r", takeId: "x", start: 0, offset: 0, length: 1, fx: { chain: [{ id: "e2", type: "eq", params: { lowCut: 150 } }] } }] },
  mix: { masterInserts: [{ id: "e3", type: "eq", params: { mid: 2 } }], masterAutomation: { "fx:e3:mid": [{ at: 0, v: 1 }] } },
} as unknown as SongData;
check("project omgezet", upgradeEq(song as Parameters<typeof upgradeEq>[0]), true);
const tr = song.tracks![0];
check("automation hernoemd", Object.keys(tr.automation!).sort(), ["fx:c1:threshold", "fx:e1:b3freq", "fx:e1:b4gain"]);
check("modulator hernoemd", tr.mods![0].target, "fx:e1:b2gain");
check("andere A/B-stand omgezet", [(tr.inserts![0].ab as { other: { params: Record<string, number> } }).other.params.b4gain, (tr.inserts![0].ab as { other: { params: Record<string, number> } }).other.params.b1freq], [-2, 20]);
check("compressor onaangeroerd", tr.inserts![1].params, { threshold: -20 });
check("region-effect omgezet", song.regions!.t[0].fx!.chain[0].params.b1freq, 150);
check("master omgezet, lijn hernoemd", [song.mix!.masterInserts![0].params.b3gain, Object.keys(song.mix!.masterAutomation!)], [2, ["fx:e3:b3gain"]]);
check("tweede keer: niets te doen", upgradeEq(song as Parameters<typeof upgradeEq>[0]), false);

// Spectrum (spectrum.ts): een sinus van amplitude 1 precies op bin 64 van 1024 is 0 dB, amplitude 0,5 is -6,02 dB;
// twee bins verder (Hann) bijna niets.
const sine = (amp: number, bin: number, n = 1024) => Float64Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * bin * i) / n));
near("sinus op volle sterkte: 0 dB", powDb(powerSpectrum(sine(1, 64))[64]), 0, 1e-9);
near("sinus op halve sterkte: -6,02 dB", powDb(powerSpectrum(sine(0.5, 64))[64]), -6.0206, 1e-3);
check("Hann: twee bins verder < -100 dB", powDb(powerSpectrum(sine(1, 64))[66]) < -100, true);
// Kromme: 48 kHz, FFT 1024 (46,875 Hz per bin); bin 64 is 3000 Hz. Op 3 kHz 0 dB min de gladmaking (de bins 63 en 65
// erbij zijn elk 1/4 van het vermogen, -6,02 dB: gemiddeld over drie bins (1 + 0,25 + 0,25) / 3 = 0,5, dus -3,01 dB).
near("kromme op 3 kHz", logCurve(powerSpectrum(sine(1, 64)), 48000, 3, 3000 / 2, 3000 * 2, 0.05)[1], -3.0103, 0.01);
// Stereo: mono, alleen links, tegengesteld.
const a1 = sine(1, 10, 256);
const neg = a1.map((v) => -v);
const zero = new Float64Array(256);
check("correlatie: mono, tegengesteld, stil", [correlation(a1, a1), correlation(a1, neg), correlation(zero, zero)].map((v) => Math.round(v * 1e9) / 1e9), [1, -1, 1]);
check("breedte: mono, alleen links, tegengesteld, stil", [stereoWidth(a1, a1), stereoWidth(a1, zero), stereoWidth(a1, neg), stereoWidth(zero, zero)].map((v) => Math.round(v * 1e9) / 1e9), [0, 0.5, 1, 0]);

// Analyzer (analyzer.ts), met de hand: goniometer, valtijd, piekhouder en de meter met een tijdconstante.
check("goniometer: mono, links, rechts, tegengesteld", [gonioPoint(1, 1), gonioPoint(1, 0), gonioPoint(0, 1), gonioPoint(1, -1)], [[0, 1], [-0.5, 0.5], [0.5, 0.5], [-1, 0]]);
// 24 dB per seconde, een halve seconde: hooguit 12 dB omlaag, omhoog meteen.
const cur = Float64Array.from([0, -10]);
fallTo(cur, [-20, -5], 0.5, 24);
check("valtijd: eerste halve seconde", [...cur], [-12, -5]);
fallTo(cur, [-20, -5], 0.5, 24);
check("valtijd: tweede halve seconde (niet onder wat er is)", [...cur], [-20, -5]);
// Piek -6 dB, daarna -30: 1,5 s blijven staan, dan 12 dB per seconde, nooit onder -30.
const pk = Float64Array.from([-6]);
const age = Float64Array.from([0]);
const seq: number[] = [];
for (let i = 0; i < 4; i++) {
  holdPeaks(pk, age, [-30], 1, 1.5, 12);
  seq.push(pk[0]);
}
check("piekhouder: staan, zakken, vloer", seq, [-6, -12, -24, -30]);
holdPeaks(pk, age, [-3], 1, 1.5, 12);
check("piekhouder: hogere waarde zet hem meteen", [pk[0], age[0]], [-3, 0]);
near("meter: na tau 63,2%", smooth(0, 1, 0.3, 0.3), 1 - Math.exp(-1), 1e-12);
near("meter: 1 - 1/e", smooth(0, 1, 0.3, 0.3), 0.6321206, 1e-6);

if (failures) {
  console.log(`\nEQ: ${failures} fout(en)`);
  process.exit(1);
}
console.log("EQ: alle controles kloppen.");
