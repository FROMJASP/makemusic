// Controles voor modulatoren (docs/modulators.md). Draait in `pnpm verify:theory`. Met de hand uitgerekend.

import { valueAt } from "../src/lib/automation";
import { newEffect } from "../src/lib/effects";
import { baseOf, lfoShape, modAt, modulatedLane, rangeOf, withModulators, type Modulator } from "../src/lib/modulators";
import type { SongData } from "../src/lib/song";
import { timeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const map = timeMap({ bpm: 120 }); // een maat is 2 s
check("vormen", [lfoShape("sine", 0.25), lfoShape("triangle", 0.25), lfoShape("triangle", 0.75), lfoShape("square", 0.6), lfoShape("saw", 0), lfoShape("ramp", 0.75)].map(r3), [1, 1, -1, -1, 1, 0.5]);
const lfo: Modulator = { id: "a", target: "pan", kind: "lfo", rate: 1, depth: 0.5, shape: "sine" };
// Eén ronde per maat: op een kwart maat het hoogst, op driekwart het laagst; met een kwart fase opgeschoven.
check("lfo", [modAt(lfo, 0.25, map), modAt(lfo, 0.75, map), modAt({ ...lfo, phase: 0.25 }, 0, map)].map(r3), [0.5, -0.5, 0.5]);
// Envelope elke maat, 100 ms op en 400 ms weg: op 50 ms half, op 300 ms (200 ms in het wegsterven) half, op 600 ms 0.
const env: Modulator = { id: "e", target: "volume", kind: "env", rate: 1, depth: -12, attack: 100, release: 400 };
const at = (ms: number) => map.bar(ms / 1000);
check("envelope", [modAt(env, at(50), map), modAt(env, at(300), map), modAt(env, at(600), map), modAt(env, 1 + at(50), map)].map(r3), [-6, -6, -0, -6].map(r3));
// Bereik en beginstand.
const eq = newEffect("eq");
check("bereik", [rangeOf("pan", {}), rangeOf(`fx:${eq.id}:midFreq`, { inserts: [eq] })], [[-1, 1], [200, 5000]]);
check("beginstand", [baseOf("volume", { volumeDb: -6 }), baseOf(`fx:${eq.id}:midFreq`, { inserts: [eq] }), baseOf("send:s1", { sends: [{ id: "s1", to: "x", db: -10 }] })], [-6, 1000, -10]);
// Een lijn: zonder automation rond de fader (pan 0,8 + LFO 0,5 wordt op 1 begrensd), met automation rond die lijn.
const lane = modulatedLane([lfo], undefined, 0.8, [-1, 1], 2, map);
check("begrensd", r3(valueAt(lane, 0.25)), 1);
check("rond de fader", r3(valueAt(lane, 0.75)), 0.3);
const onLane = modulatedLane([lfo], [{ at: 0, v: -0.5 }, { at: 2, v: 0.5 }], 0, [-1, 1], 2, map);
// De lijn op 1,25 is -0,5 + 1,25/2 = 0,125; de LFO daar +0,5.
check("rond de lijn", r3(valueAt(onLane, 1.25)), 0.625);
check("dicht genoeg", lane.length >= 2 * 64, true);
check("uit telt niet", modulatedLane([{ ...lfo, bypass: true }], undefined, 0, [-1, 1], 2, map), []);
// Het stuk: zonder modulatoren hetzelfde object; met: de lijn staat in de automation, de rest blijft.
const song = (): SongData => ({
  key: { tonic: "C", mode: "major" } as SongData["key"],
  bpm: 120,
  sections: [{ id: "a", name: "A", bars: [{ chord: "" }, { chord: "" }] }],
  tracks: [{ id: "t", name: "T", channel: 0, armed: false, volumeDb: -3, automation: { pan: [{ at: 0, v: 0 }] } }],
});
const s0 = song();
check("zonder: hetzelfde", withModulators(s0) === s0, true);
const s1 = song();
s1.tracks![0].mods = [{ ...env, depth: -6 }];
const m1 = withModulators(s1);
check("met: volume-lijn", r3(valueAt(m1.tracks![0].automation!.volume, at(50))), -6);
check("met: pan blijft", m1.tracks![0].automation!.pan, [{ at: 0, v: 0 }]);
check("met: origineel ongemoeid", s1.tracks![0].automation!.volume, undefined);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (modulatoren).`);
  process.exit(1);
}
console.log("Modulatoren: alle controles kloppen.");
