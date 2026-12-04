// Controles voor de hardware-insert (docs/hwinsert.md): kanaalkeuze, wat een Ping-meting zegt en de spec voor de
// motor. Het geluid (sturen, terug lezen op het volgnummer, PDC, offline droog) staat in de motortests
// (hwinsert:: en fx::tests::hardware_insert_live_en_offline). Alle verwachte waarden met de hand uitgeschreven.

import { hwChannels, pairOf, pingDb, pingMs, pingVerdict } from "../src/lib/hwInsert";
import { newEffect, type Effect } from "../src/lib/effects";
import { insertSpecs } from "../src/lib/nativeSpec";
import { timeMap } from "../src/lib/tempoMap";
import { hasPresets } from "../src/lib/presetClean";
import { liveChain, REGION_FX_TYPES } from "../src/lib/regionFx";
import { fxKey } from "../src/lib/automation";
import type { SongData } from "../src/lib/song";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// Kanalen: stereo in paren vanaf 1-2, een los laatste kanaal valt weg; de huidige keuze staat er altijd tussen.
check("stereo, 4 kanalen", hwChannels(4, true, 2), [{ value: 0, label: "1-2" }, { value: 2, label: "3-4" }]);
check("stereo, 5 kanalen", hwChannels(5, true, 0), [{ value: 0, label: "1-2" }, { value: 2, label: "3-4" }]);
check("mono, 3 kanalen", hwChannels(3, false, 1), [{ value: 0, label: "1" }, { value: 1, label: "2" }, { value: 2, label: "3" }]);
check("kaart niet aangesloten", hwChannels(2, true, 6), [{ value: 0, label: "1-2" }, { value: 6, label: "7-8" }]);
check("geen kanalen", hwChannels(0, false, 0), [{ value: 0, label: "1" }]);
check("paar van een kanaal", [pairOf(0), pairOf(1), pairOf(2), pairOf(3), pairOf(7)], [0, 0, 2, 2, 6]);

// Ping: de tik gaat op 0,5 uit. Onder 0,002 (-54 dBFS) is niets terug, onder 0,02 (-34 dBFS) zwak.
check("oordeel", [0, NaN, 0.001, 0.002, 0.019, 0.02, 0.25].map(pingVerdict), ["none", "none", "none", "weak", "weak", "ok", "ok"]);
// 480 / 48000 = 10 ms; 441 / 44100 = 10 ms; 100 / 48000 = 2,0833 ms wordt 2,08.
check("milliseconden", [pingMs(480, 48000), pingMs(441, 44100), pingMs(100, 48000), pingMs(1, 0)], [10, 10, 2.08, 0]);
// 20·log10(0,5) = -6,02; 0,25 is -12,04; 0,1 is -20.
check("niveau in dB", [pingDb(0.5), pingDb(0.25), pingDb(0.1), pingDb(0) === -Infinity], [-6, -12, -20, true]);

// Nieuw: uitgang 3-4, ingang 1-2, stereo, zonder sturen of terug, nog niet gemeten.
const hw = newEffect("hwinsert");
check("nieuw", hw.params, { out: 2, in: 0, stereo: 1, send: 0, ret: 0, latency: 0 });
check("geen presets", hasPresets("hwinsert"), false);
check("niet op een region", [REGION_FX_TYPES.includes("hwinsert"), liveChain([hw]).length], [false, 0]);

// De motor krijgt alle parameters; alleen sturen en terug zijn te automatiseren (in seconden: 120 bpm, maat 1 = 2 s).
const song = { key: { tonic: "C", mode: "major" }, bpm: 120, sections: [{ id: "a", name: "A", bars: [] }], tracks: [] } as unknown as SongData;
const map = timeMap(song);
const mine: Effect = { ...hw, id: "hw", params: { out: 4, stereo: 0, send: -6, latency: 2.5 } };
const lanes = { [fxKey("hw", "send")]: [{ at: 1, v: -3 }], [fxKey("hw", "latency")]: [{ at: 1, v: 9 }] };
check("spec", insertSpecs([mine], lanes, map), [{ id: "hw", type: "hwinsert", params: { out: 4, in: 0, stereo: 0, send: -6, ret: 0, latency: 2.5 }, auto: { send: [[2, -3]] } }]);
check("uitgezet niet in de spec", insertSpecs([{ ...mine, bypass: true }], undefined, map), []);

if (failures) {
  console.log(`\n${failures} FOUT-regels`);
  process.exit(1);
}
console.log("hardware-insert: alle controles kloppen.");
