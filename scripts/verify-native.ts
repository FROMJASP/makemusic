// Controle: speelt de eigen motor van de app alles wat de browser laat horen?
// Elk spoor, de akkoordbegeleiding en de klik moeten een plek krijgen in wat
// de motor speelt (buildSpec), met dezelfde maten en volumes. De verwachte
// waarden staan hier met de hand uitgeschreven.
//
// pnpm verify:native

import type { Take } from "../src/db/schema";
import { buildSpec, needsStem, stemMembers, stemsNeeded, stemKey, takeSegments } from "../src/lib/nativeSpec";
import { compsOf, deleteComp, newComp, renameComp, switchComp, toggleHidden } from "../src/lib/comps";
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

// 8b. Groepen. Gitaar en drums in groep "g" zonder effecten: de groep is een bus
// in de motor, de leden spelen erin. Met een effect op de groep wordt de groep één
// stem van al zijn leden, en spelen de leden niet meer los.
const grouped: SongData = {
  ...song,
  tracks: [
    { ...song.tracks![0], group: "g" },
    song.tracks![1],
    { ...song.tracks![2], group: "g" },
    { id: "g", name: "Band", channel: 0, armed: false, kind: "group", volumeDb: -2, pan: 0.1 },
  ],
};
const gstems = Object.fromEntries(stemsNeeded(grouped).map((id) => [id, { sampleId: `S-${id}`, start: 0, length: 10 }]));
const gspec = buildSpec({ song: grouped, takes, audible: () => true, stems: gstems });
const gt = (id: string) => gspec.tracks.find((t) => t.id === id);
check("groep zonder effecten: een bus", [gt("g")?.isBus, gt("g")?.regions.length, gt("g")?.volumeDb, gt("g")?.pan], [true, 0, -2, 0.1]);
check("leden spelen in de bus", [gt("gtr")?.bus, gt("drm")?.bus, gt("voc")?.bus], ["g", "g", undefined]);
check("groep zonder effecten is geen stem", stemsNeeded(grouped).includes("g"), false);
const fx: SongData = { ...grouped, tracks: grouped.tracks!.map((t) => (t.id === "g" ? { ...t, inserts: [newEffect("comp")] } : t)) };
const fstems = Object.fromEntries(stemsNeeded(fx).map((id) => [id, { sampleId: `S-${id}`, start: 0, length: 10 }]));
const fspec = buildSpec({ song: fx, takes, audible: () => true, stems: fstems });
check("groep met effect: één stem, de leden niet los", [stemsNeeded(fx).sort(), fspec.tracks.map((t) => t.id)], [["__chords", "g", "voc"], ["voc", "g", "__chords"]]);
check("de stem van de groep is stereo en geen bus", [fspec.tracks[1].isBus, fspec.tracks[1].regions[0]?.raw], [undefined, true]);
check("leden van de groepsstem: wat te horen is en niet opgenomen wordt", stemMembers(fx, "g", (id) => id !== "drm", new Set()), ["gtr"]);
check("een lid dempen geeft een andere groepsstem", stemKey(fx, takes, "g", ["gtr", "drm"]) !== stemKey(fx, takes, "g", ["gtr"]), true);
check("een fader van een lid geeft een andere groepsstem", stemKey(fx, takes, "g", ["gtr"]) !== stemKey({ ...fx, tracks: fx.tracks!.map((t) => (t.id === "gtr" ? { ...t, volumeDb: -10 } : t)) }, takes, "g", ["gtr"]), true);

// 9. Een opname in takes. 1000 Hz en 120 bpm: een maat is 2000 monsters.
// Opname van maat 2 tot 6 (monsters 4000 tot 12000).
const base = { sampleRate: 1000, barFrames: 2000, from: 2, to: 6, looping: false };
// Opname begon 1500 monsters voor maat 2 (aftellen), 9000 monsters lang: tot monster 11500.
check("hele opname, region vanaf de maatgrens", takeSegments({ ...base, startFrame: 2500, frames: 9000 }), [
  { fileFrom: 0, fileTo: 9000, offsetMs: 1500, barCount: 4, lap: 0 },
]);
// Gestopt midden in maat 4: 4000 tot 7000 is 1,5 maat, naar boven 2 (niets valt weg).
check("gestopt midden in een maat", takeSegments({ ...base, startFrame: 4000, frames: 3000 })[0].barCount, 2);
// Opname begon 200 monsters na de maatgrens: 200 monsters stilte ervoor.
check("begon na de maatgrens", takeSegments({ ...base, startFrame: 4200, frames: 5000 }), [
  { fileFrom: -200, fileTo: 5000, offsetMs: 0, barCount: 3, lap: 0 },
]);
// Opnemen vanaf de playhead midden in maat 2 (2,5 is monster 5000), afgeteld vanaf
// monster 1000: het aftellen blijft verborgen in de take (offset 4000 monsters = 4000 ms),
// zodat je de region naar links kunt uitrekken. Gestopt op 10000: 5000 monsters is 2,5 maat, dus 3.
check("vanaf de playhead midden in een maat", takeSegments({ ...base, from: 2.5, startFrame: 1000, frames: 9000 }), [
  { fileFrom: 0, fileTo: 9000, offsetMs: 4000, barCount: 3, lap: 0 },
]);
// Alleen afgeteld: niets.
check("alleen afgeteld", takeSegments({ ...base, startFrame: 0, frames: 3990 }), []);
// Lus van maat 2 tot 4 (4000 monsters), opname vanaf 3000, 9000 lang: tot 12000 op een doorlopende tijdlijn.
// Ronde 1: 4000-8000 (bestand 1000-5000), ronde 2: 8000-12000 (bestand 5000-9000).
check("lus: een take per ronde", takeSegments({ ...base, to: 4, looping: true, startFrame: 3000, frames: 9000 }), [
  { fileFrom: 1000, fileTo: 5000, offsetMs: 0, barCount: 2, lap: 1 },
  { fileFrom: 5000, fileTo: 9000, offsetMs: 0, barCount: 2, lap: 2 },
]);

// 10. Meerdere comps per spoor.
{
  const r = (id: string, start: number) => ({ id, takeId: "t1", start, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 });
  const s0: SongData = { ...song, regions: { gtr: [r("a", 0)] }, comps: undefined };
  check("zonder comps: één comp met wat er nu is", compsOf(s0, "gtr", [r("a", 0)]), { active: 0, sets: [{ name: "Comp 1", regions: [r("a", 0)] }] });
  // Nieuwe comp: kopie wordt actief; de oude blijft bewaard.
  const s1 = newComp(s0, "gtr", s0.regions!.gtr);
  check("nieuwe comp actief", [s1.comps!.gtr.active, s1.comps!.gtr.sets.map((x) => x.name)], [1, ["Comp 1", "Comp 2"]]);
  check("nieuwe comp is een kopie", s1.regions!.gtr.map((x) => x.start), [0]);
  // In comp 2 de region verplaatsen, dan terug naar comp 1: die is onveranderd.
  const moved = { ...s1, regions: { gtr: [r("a-c2", 4)] } };
  const back = switchComp(moved, "gtr", moved.regions.gtr, 0);
  check("terug naar comp 1", back.regions!.gtr.map((x) => x.start), [0]);
  check("comp 2 bewaard met zijn wijziging", back.comps!.gtr.sets[1].regions.map((x) => x.start), [4]);
  check("hernoemen", renameComp(back, "gtr", back.regions!.gtr, 1, " Koor ").comps!.gtr.sets[1].name, "Koor");
  // De actieve weggooien: de vorige wordt actief.
  const again = switchComp(back, "gtr", back.regions!.gtr, 1);
  const del = deleteComp(again, "gtr", again.regions!.gtr, 1);
  check("actieve comp weg, vorige actief", [del.comps!.gtr.active, del.regions!.gtr.map((x) => x.start)], [0, [0]]);
  check("laatste comp blijft", deleteComp(s0, "gtr", s0.regions!.gtr, 0), s0);
  check("verbergen en tonen", [toggleHidden(undefined, "x"), toggleHidden(["x", "y"], "x")], [["x"], ["y"]]);
}

if (failures) {
  console.log(`\n${failures} controle(s) fout.`);
  process.exit(1);
}
console.log("De motor krijgt alles wat de browser laat horen.");
