// Controle: speelt de eigen motor van de app alles wat de browser laat horen?
// Elk spoor, de akkoordbegeleiding en de klik moeten een plek krijgen in wat
// de motor speelt (buildSpec), met dezelfde maten en volumes. De verwachte
// waarden staan hier met de hand uitgeschreven.
//
// pnpm verify:native

import type { Take } from "../src/db/schema";
import { buildSpec, needsStem, stemsNeeded, stemKey } from "../src/lib/nativeSpec";
import { defaultKit } from "../src/lib/drums";
import { bars, type SongData } from "../src/lib/song";
import { newEffect } from "../src/lib/effects";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) return;
  failures++;
  console.log(`FOUT ${name}\n  verwacht: ${e}\n  kreeg:    ${a}`);
}

const take = (id: string, trackId: string): Take => ({
  id, songId: "s", name: id, storage: "local", file: "", mime: "audio/wav", durationMs: 4000, offsetMs: 0,
  startBar: 0, barCount: 2, bpm: 120, lap: 0, trackId, createdAt: new Date(0),
});

// 120 bpm: een maat is 2 seconden.
const song: SongData = {
  key: { tonic: "C", mode: "major" },
  bpm: 120,
  sections: [{ id: "a", name: "A", bars: bars(8) }],
  tracks: [
    { id: "gtr", name: "Guitar", channel: 0, armed: false, volumeDb: -3, pan: -0.4 },
    { id: "voc", name: "Vocal", channel: 1, armed: false, inserts: [newEffect("eq")] },
    { id: "drm", name: "Drums", channel: 0, armed: false, kind: "drums", drums: defaultKit("Pattern 1"), volumeDb: -6, pan: 0.2 },
  ],
  regions: {
    gtr: [{ id: "r1", takeId: "t1", start: 1.5, offset: 0.25, length: 3, fadeIn: 0.1, fadeOut: 0.2, gainDb: -2 }],
    voc: [{ id: "r2", takeId: "t2", start: 0, offset: 0, length: 4, fadeIn: 0, fadeOut: 0 }],
  },
  mix: { masterDb: -1, click: { volumeDb: -4, pan: 0.5 }, chords: { volumeDb: -8, pan: -0.1 } },
};
song.sections[0].bars[0].chord = "C";
const takes = [take("t1", "gtr"), take("t2", "voc")];
const stems = Object.fromEntries(stemsNeeded(song).map((id) => [id, { sampleId: `S-${id}`, start: 0.5, length: 10 }]));
const muted = new Set(["voc"]);
const spec = buildSpec({ song, takes, audible: (id) => !muted.has(id), stems });

// 1. Elk spoor, plus de begeleiding, in de volgorde van het project.
check("alle sporen en de begeleiding", spec.tracks.map((t) => t.id), ["gtr", "voc", "drm", "__chords"]);
// 2. Welke sporen als stem: drums, een spoor met effecten, de begeleiding.
check("stems nodig", stemsNeeded(song), ["voc", "drm", "__chords"]);
check("gitaar zonder effecten is geen stem", needsStem(song.tracks![0]), false);
// 3. Een audiospoor zonder effecten: regions in seconden. Start 1,5 maat = 3 s.
check("gitaar-region", spec.tracks[0].regions, [{ takeId: "t1", start: 3, offset: 0.25, length: 3, fadeIn: 0.1, fadeOut: 0.2, gainDb: -2 }]);
check("gitaar fader en pan", [spec.tracks[0].volumeDb, spec.tracks[0].pan, spec.tracks[0].audible], [-3, -0.4, true]);
// 4. Stems: één region op de plek waar het geluid begint.
check("drums als stem", spec.tracks[2].regions, [{ takeId: "S-drm", start: 0.5, offset: 0, length: 10, fadeIn: 0, fadeOut: 0, gainDb: 0, raw: true }]);
check("drums fader en pan", [spec.tracks[2].volumeDb, spec.tracks[2].pan], [-6, 0.2]);
check("begeleiding fader en pan", [spec.tracks[3].volumeDb, spec.tracks[3].pan], [-8, -0.1]);
// 5. Dempen telt.
check("gedempt spoor", spec.tracks[1].audible, false);
// 6. Master en klik.
check("master en klik", [spec.masterDb, spec.clickDb, spec.clickPan, spec.clickAudible], [-1, -4, 0.5, true]);
// 7. Bij opnemen speelt het spoor waarop je speelt niet mee.
const rec = buildSpec({ song, takes, audible: () => true, stems, skip: new Set(["gtr"]) });
check("opnemen: zonder het scherpe spoor", rec.tracks.map((t) => t.id), ["voc", "drm", "__chords"]);
// 8. De vingerafdruk van een stem verandert als het geluid verandert, en anders niet.
const k1 = stemKey(song, takes, "drm");
const changed = structuredClone(song);
changed.tracks![2].drums!.patterns[0].swing = 0.62;
check("zelfde drums, zelfde afdruk", stemKey(structuredClone(song), takes, "drm"), k1);
check("ander patroon, andere afdruk", stemKey(changed, takes, "drm") !== k1, true);
const louder = structuredClone(song);
louder.tracks![2].volumeDb = 0;
check("fader telt niet mee in de afdruk", stemKey(louder, takes, "drm"), k1);
const chords = structuredClone(song);
chords.sections[0].bars[1].chord = "G";
check("ander akkoord, andere begeleiding", stemKey(chords, takes, "__chords") !== stemKey(song, takes, "__chords"), true);

if (failures) {
  console.log(`\n${failures} controle(s) fout.`);
  process.exit(1);
}
console.log("De motor krijgt alles wat de browser laat horen.");
