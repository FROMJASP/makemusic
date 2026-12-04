// Controles voor ARA (docs/ara.md): het model van een spoor en wat de motor krijgt. Draait in `pnpm verify:theory`.
// Verwachte waarden met de hand (120 bpm, 4/4: een maat is 2 s, een kwartnoot 0,5 s).

import type { Take } from "../src/db/schema";
import { araFeature, araInsert, araModel } from "../src/lib/ara";
import { newEffect, newPluginEffect } from "../src/lib/effects";
import { buildSpec } from "../src/lib/nativeSpec";
import { bars, type SongData } from "../src/lib/song";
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
const take = (id: string, name: string): Take => ({
  id, songId: "s", name, storage: "local", file: "", mime: "audio/wav", durationMs: 4000, offsetMs: 0,
  startBar: 0, barCount: 2, bpm: 120, lap: 0, trackId: "voc", createdAt: new Date(0),
});
const melodyne = newPluginEffect({ format: "clap", path: "/x/Melodyne.clap", id: "com.celemony.melodyne", name: "Melodyne", vendor: "Celemony", ara: true });
const song: SongData = {
  key: { tonic: "C", mode: "major" },
  bpm: 120,
  sections: [{ id: "a", name: "A", bars: bars(4) }],
  meters: [{ bar: 2, num: 3, den: 4 }],
  tracks: [
    { id: "gtr", name: "Guitar", channel: 0, armed: false },
    { id: "voc", name: "Vocal", channel: 1, armed: false, inserts: [melodyne, newEffect("eq")] },
  ],
  regions: {
    gtr: [{ id: "g1", takeId: "t9", start: 0, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 }],
    voc: [
      { id: "r1", takeId: "t1", start: 0.5, offset: 0.25, length: 1.5, fadeIn: 0.1, fadeOut: 0.1 },
      { id: "r2", takeId: "t2", start: 2, offset: 0, length: 1, fadeIn: 0, fadeOut: 0 },
      { id: "r3", takeId: "t1", start: 3, offset: 2, length: 0.5, fadeIn: 0, fadeOut: 0 },
      { id: "rm", takeId: "t1", start: 3.5, offset: 0, length: 1, fadeIn: 0, fadeOut: 0, mute: true },
    ],
  },
};
const takes = [take("t1", "Take 1"), take("t2", "Take 2"), take("t9", "Gtr")];
const map = timeMap(song);

check("kenmerk", [araFeature(["audio-effect", "ara:supported"]), araFeature(["ara:required"]), araFeature(["audio-effect"]), araFeature(undefined)], [true, true, false, false]);
check("ARA-insert van het spoor", araInsert(song.tracks![1])?.id, melodyne.id);
check("niet als tweede insert", araInsert({ ...song.tracks![1], inserts: [newEffect("eq"), melodyne] }), null);
check("niet uitgezet", araInsert({ ...song.tracks![1], inserts: [{ ...melodyne, bypass: true }] }), null);
check("niet op een groep", araInsert({ ...song.tracks![1], kind: "group" }), null);

const m = araModel(song, song.tracks![1], takes, "gtr", map);
check("bronnen: elke take één keer", m.sources, [{ id: "t1", name: "Take 1", path: "" }, { id: "t2", name: "Take 2", path: "" }]);
// Maat 0,5 is 1 s; maat 2 is 4 s; maat 3 is (2 maten van 4/4 = 4 s) + 1 maat van 3/4 = 1,5 s, dus 5,5 s.
check("regions in seconden, gedempte niet", m.regions, [
  { id: "r1", source: "t1", name: "Take 1", start: 1, duration: 1.5, offset: 0.25 },
  { id: "r2", source: "t2", name: "Take 2", start: 4, duration: 1, offset: 0 },
  { id: "r3", source: "t1", name: "Take 1", start: 5.5, duration: 0.5, offset: 2 },
]);
check("tempo per maat (seconde, kwartnoot)", m.tempo.slice(0, 5), [[0, 0], [2, 4], [4, 8], [5.5, 11], [7, 14]]);
check("maatsoorten", m.signatures, [[4, 4, 0], [3, 4, 8]]);

// Wat de motor krijgt: het ARA-spoor zonder eigen regions, het model op het eerste insert; de rest gewoon.
const spec = buildSpec({ song, takes, audible: () => true, stems: {}, fx: true });
const voc = spec.tracks.find((t) => t.id === "voc")!;
check("ARA-spoor speelt zijn regions niet zelf", voc.regions.length, 0);
check("model op het ARA-insert", voc.inserts?.[0].plugin?.ara?.model.regions.map((r) => r.id), ["r1", "r2", "r3"]);
check("tweede insert zonder model", voc.inserts?.[1].plugin, undefined);
check("ander spoor gewoon", spec.tracks.find((t) => t.id === "gtr")!.regions.length, 1);
// Met een archief gaat dat mee.
const withArchive: SongData = { ...song, tracks: [song.tracks![0], { ...song.tracks![1], inserts: [{ ...melodyne, ara: { archive: "QUJD" } }, newEffect("eq")] }] };
check("archief mee", buildSpec({ song: withArchive, takes, audible: () => true, stems: {}, fx: true }).tracks.find((t) => t.id === "voc")!.inserts?.[0].plugin?.ara?.archive, "QUJD");
// Een motor zonder effecten (oude app): geen ARA-model (het spoor gaat dan als stem, zoals elk spoor met inserts).
check("zonder fx geen model", JSON.stringify(buildSpec({ song, takes, audible: () => true, stems: {} })).includes('"ara"'), false);

if (failures) {
  console.log(`ARA: ${failures} fout(en)`);
  process.exit(1);
}
console.log("ARA: alle controles kloppen.");
