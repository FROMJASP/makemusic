// Controle: speelt de eigen motor van de app alles wat de browser laat horen?
// Elk spoor, de akkoordbegeleiding en de klik moeten een plek krijgen in wat
// de motor speelt (buildSpec), met dezelfde maten en volumes. De verwachte
// waarden staan hier met de hand uitgeschreven.
//
// pnpm verify:native

import type { Take } from "../src/db/schema";
import { buildSpec, canFreeze, freezeKey, frozenOf, needsStem, stemMembers, stemsNeeded, stemKey, takeSegments, tapSpec } from "../src/lib/nativeSpec";
import { compsOf, deleteComp, newComp, renameComp, switchComp, toggleHidden } from "../src/lib/comps";
import { defaultKit } from "../src/lib/drums";
import { constantMap, TimeMap } from "../src/lib/tempoMap";
import { bars, type SongData } from "../src/lib/song";
import { adoptDrumKind, adoptMidiKind, instrumentOf } from "../src/lib/midi";
import { usesMidi } from "../src/lib/engineBounce";
import { newEffect, newPluginEffect } from "../src/lib/effects";
import { fxKey, paramsOf, sorted, valueAt } from "../src/lib/automation";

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
check("alle sporen (de akkoorden zijn een liniaal, geen geluid)", spec.tracks.map((t) => t.id), ["gtr", "voc", "drm"]);
// 2. Welke sporen als stem: drums, een spoor met effecten, de begeleiding.
check("stems nodig", stemsNeeded(song), ["voc", "drm"]);
check("gitaar zonder effecten is geen stem", needsStem(song.tracks![0]), false);
// 3. Een audiospoor zonder effecten: regions in seconden. Start 1,5 maat = 3 s.
check("gitaar-region", spec.tracks[0].regions, [{ takeId: "t1", start: 3, offset: 0.25, length: 3, fadeIn: 0.1, fadeOut: 0.2, gainDb: -2 }]);
check("gitaar fader en pan", [spec.tracks[0].volumeDb, spec.tracks[0].pan, spec.tracks[0].audible], [-3, -0.4, true]);
// 4. Stems: één region op de plek waar het geluid begint.
check("drums als stem", spec.tracks[2].regions, [{ takeId: "S-drm", start: 0.5, offset: 0, length: 10, fadeIn: 0, fadeOut: 0, gainDb: 0, raw: true }]);
check("drums fader en pan", [spec.tracks[2].volumeDb, spec.tracks[2].pan], [-6, 0.2]);
// 5. Dempen telt.
check("gedempt spoor", spec.tracks[1].audible, false);
// 6. Master en klik.
check("master en klik", [spec.masterDb, spec.clickDb, spec.clickPan, spec.clickAudible], [-1, -4, 0.5, true]);
// 7. Bij opnemen speelt het spoor waarop je speelt niet mee.
const rec = buildSpec({ song, takes, audible: () => true, stems, skip: new Set(["gtr"]) });
check("opnemen: zonder het scherpe spoor", rec.tracks.map((t) => t.id), ["voc", "drm"]);
// 8. De vingerafdruk van een stem verandert als het geluid verandert, en anders niet.
const k1 = stemKey(song, takes, "drm");
const changed = structuredClone(song);
changed.tracks![2].drums!.patterns[0].swing = 0.62;
check("zelfde drums, zelfde afdruk", stemKey(structuredClone(song), takes, "drm"), k1);
check("ander patroon, andere afdruk", stemKey(changed, takes, "drm") !== k1, true);
const louder = structuredClone(song);
louder.tracks![2].volumeDb = 0;
check("fader telt niet mee in de afdruk", stemKey(louder, takes, "drm"), k1);
// De akkoorden klinken niet meer (een liniaal): nergens een begeleidingsspoor.
check("geen begeleiding in de motor", spec.tracks.some((t) => t.id === "__chords"), false);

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
check("groep met effect: één stem, de leden niet los", [stemsNeeded(fx).sort(), fspec.tracks.map((t) => t.id)], [["g", "voc"], ["voc", "g"]]);
check("de stem van de groep is stereo en geen bus", [fspec.tracks[1].isBus, fspec.tracks[1].regions[0]?.raw], [undefined, true]);
check("leden van de groepsstem: wat te horen is en niet opgenomen wordt", stemMembers(fx, "g", (id) => id !== "drm", new Set()), ["gtr"]);
check("een lid dempen geeft een andere groepsstem", stemKey(fx, takes, "g", ["gtr", "drm"]) !== stemKey(fx, takes, "g", ["gtr"]), true);
check("een fader van een lid geeft een andere groepsstem", stemKey(fx, takes, "g", ["gtr"]) !== stemKey({ ...fx, tracks: fx.tracks!.map((t) => (t.id === "gtr" ? { ...t, volumeDb: -10 } : t)) }, takes, "g", ["gtr"]), true);

// 9. Een opname in takes. 1000 Hz en 120 bpm: een maat is 2000 monsters.
// Opname van maat 2 tot 6 (monsters 4000 tot 12000).
const base = { sampleRate: 1000, map: constantMap(120), from: 2, to: 6, looping: false };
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

// Met een tempokaart: vanaf maat 2 in 3/4 (op 120 een maat van 1,5 s = 1500 monsters). Maat 2 is monster 4000,
// maat 4 is 7000. Opname vanaf 3000, 5000 lang (tot 8000): 3000 monsters na maat 2 is precies 2 maten.
const meter = new TimeMap({ bpm: 120, meters: [{ bar: 2, num: 3, den: 4 }] });
check("tempokaart: opname in 3/4", takeSegments({ ...base, map: meter, to: 4, startFrame: 3000, frames: 5000 }), [
  { fileFrom: 0, fileTo: 5000, offsetMs: 1000, barCount: 2, lap: 0 },
]);
check("tempokaart: lus in 3/4", takeSegments({ ...base, map: meter, to: 4, looping: true, startFrame: 3000, frames: 7000 }), [
  { fileFrom: 1000, fileTo: 4000, offsetMs: 0, barCount: 2, lap: 1 },
  { fileFrom: 4000, fileTo: 7000, offsetMs: 0, barCount: 2, lap: 2 },
]);
// De spec: een region op maat 3 staat in de motor op 5,5 s (4 s plus een 3/4-maat van 1,5 s), MIDI ook via de kaart.
{
  const song2: SongData = { ...song, meters: [{ bar: 2, num: 3, den: 4 }], regions: { gtr: [{ id: "r", takeId: "t1", start: 3, offset: 0, length: 1, fadeIn: 0, fadeOut: 0 }] } };
  const sp = buildSpec({ song: song2, takes, audible: () => true, stems: {} });
  check("tempokaart: region in seconden", sp.tracks.find((t) => t.id === "gtr")?.regions[0]?.start, 5.5);
}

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

// 11. Automation. 120 bpm: een maat is 2 seconden.
{
  const eq = song.tracks![1].inserts![0];
  const auto: SongData = {
    ...song,
    tracks: song.tracks!.map((t) =>
      t.id === "gtr" ? { ...t, automation: { volume: [{ at: 2, v: -12 }, { at: 1, v: 0 }], pan: [] } }
        : t.id === "voc" ? { ...t, automation: { pan: [{ at: 0.5, v: 1 }], [fxKey(eq.id, "b7gain")]: [{ at: 1, v: 6 }] } }
          : t,
    ),
    mix: { ...song.mix, masterAutomation: { volume: [{ at: 3, v: -6 }] } },
  };
  const aspec = buildSpec({ song: auto, takes, audible: () => true, stems });
  // Volume in seconden en op volgorde; een lege lijn gaat niet mee (dan geldt de knop).
  check("volumelijn van de gitaar in seconden", [aspec.tracks[0].volumeAuto, aspec.tracks[0].panAuto], [[[2, 0], [4, -12]], undefined]);
  // Een stem (de zang met een EQ): de motor doet volume en pan, dus de panlijn gaat mee.
  check("panlijn van een stem", aspec.tracks[1].panAuto, [[1, 1]]);
  check("mastervolume", aspec.masterAuto, [[6, -6]]);
  check("zonder automation geen velden", [spec.tracks[0].volumeAuto, spec.masterAuto], [undefined, undefined]);
  // Een lijn van een effect zit in de stem: een andere lijn is een andere stem, een panlijn niet.
  check("effectlijn verandert de stem", stemKey(auto, takes, "voc") !== stemKey(song, takes, "voc"), true);
  const panOnly: SongData = { ...song, tracks: song.tracks!.map((t) => (t.id === "voc" ? { ...t, automation: { pan: [{ at: 0, v: 1 }] } } : t)) };
  check("panlijn verandert de stem niet", stemKey(panOnly, takes, "voc"), stemKey(song, takes, "voc"));
  // De lijn tussen de punten, met de hand: van 0 op maat 1 naar -12 op maat 2.
  const pts = sorted(auto.tracks![0].automation!.volume);
  check("lijn: voor, tussen, na", [valueAt(pts, 0), valueAt(pts, 1.25), valueAt(pts, 1.5), valueAt(pts, 9)], [0, -3, -6, -12]);
  // Wat te automatiseren is: volume, pan en van de EQ per band frequentie en gain; de galm niet in grootte en toon.
  check("parameters van een spoor met EQ", paramsOf([eq], true).map((p) => p.key), ["volume", "pan", ...["b1freq", "b1gain", "b2freq", "b2gain", "b3freq", "b3gain", "b4freq", "b4gain", "b5freq", "b5gain", "b6freq", "b6gain", "b7freq", "b7gain", "b8freq", "b8gain"].map((k) => fxKey(eq.id, k))]);
  const rev = newEffect("reverb");
  check("galm: alleen pre-delay, mix en dry", paramsOf([rev], false).map((p) => p.key), ["volume", fxKey(rev.id, "predelay"), fxKey(rev.id, "mix"), fxKey(rev.id, "dry")]);
  // Een groep met effecten: de lijnen van een lid zitten in zijn stem.
  const lidAuto = { ...fx, tracks: fx.tracks!.map((t) => (t.id === "gtr" ? { ...t, automation: { volume: [{ at: 0, v: -6 }] } } : t)) };
  check("lijn van een lid verandert de groepsstem", stemKey(lidAuto, takes, "g", ["gtr"]) !== stemKey(fx, takes, "g", ["gtr"]), true);
}

// 12. Inserts in de motor (app 0.24.0 en later, `fx`): de motor rekent de effecten
// zelf. Geen stems meer voor effecten; drums blijven een stem, maar droog.
{
  const eq = song.tracks![1].inserts![0];
  const off = newEffect("delay");
  off.bypass = true;
  const comp = newEffect("comp");
  comp.params.threshold = -30;
  const lim = newEffect("limiter");
  const live: SongData = {
    ...fx,
    tracks: fx.tracks!.map((t) =>
      t.id === "voc"
        ? { ...t, inserts: [eq, off], automation: { [fxKey(eq.id, "b7gain")]: [{ at: 2, v: -6 }, { at: 1, v: 3 }], [fxKey(off.id, "mix")]: [{ at: 0, v: 50 }] } }
        : t.id === "drm"
          ? { ...t, inserts: [comp] }
          : t,
    ),
    mix: { ...fx.mix, masterInserts: [lim], masterAutomation: { [fxKey(lim.id, "gain")]: [{ at: 0, v: 3 }] } },
  };
  check("met fx alleen drums een stem", stemsNeeded(live, new Set(), true), ["drm"]);
  check("met fx is een spoor met effecten geen stem", needsStem(live.tracks!.find((t) => t.id === "voc")!, true), false);
  const lstems = Object.fromEntries(stemsNeeded(live, new Set(), true).map((id) => [id, { sampleId: `S-${id}`, start: 0, length: 10 }]));
  const lspec = buildSpec({ song: live, takes, audible: () => true, stems: lstems, fx: true });
  const lt = (id: string) => lspec.tracks.find((t) => t.id === id);
  // Alle sporen los, de groep is een bus (met zijn compressor als insert), de leden in de bus.
  check("met fx: elk spoor los en de groep een bus", [lspec.tracks.map((t) => t.id), lt("g")?.isBus, lt("gtr")?.bus, lt("drm")?.bus], [["gtr", "voc", "drm", "g"], true, "g", "g"]);
  // De zang: zijn regions, en alleen de EQ (de uitgezette delay valt weg), met alle
  // vijf parameters ingevuld en de lijn in seconden op volgorde (maat 1 = 2 s).
  check("zang speelt zijn regions", lt("voc")?.regions.map((r) => r.takeId), ["t2"]);
  check("inserts van de zang", lt("voc")?.inserts, [
    { id: eq.id, type: "eq", params: { ...eq.params }, auto: { b7gain: [[2, 3], [4, -6]] } },
  ]);
  check("drums: een stem met de compressor erachter", [lt("drm")?.regions[0]?.raw, lt("drm")?.inserts?.map((e) => [e.type, e.params.threshold])], [true, [["comp", -30]]]);
  check("groep heeft zijn compressor", lt("g")?.inserts?.map((e) => e.type), ["comp"]);
  check("master-inserts met lijn", lspec.masterInserts, [{ id: lim.id, type: "limiter", params: { ceiling: -1, gain: 0 }, auto: { gain: [[0, 3]] } }]);
  check("zonder fx geen inserts in het arrangement", [spec.tracks.some((t) => "inserts" in t), "masterInserts" in buildSpec({ song: live, takes, audible: () => true, stems: lstems })], [false, false]);
  // De drumstem is droog: zijn effecten veranderen hem niet, wel zijn noten.
  const louder = { ...live, tracks: live.tracks!.map((t) => (t.id === "drm" ? { ...t, inserts: [{ ...comp, params: { ...comp.params, ratio: 9 } }] } : t)) };
  check("droge stem hangt niet af van de inserts", stemKey(louder, takes, "drm", [], true), stemKey(live, takes, "drm", [], true));
  check("een stem met effecten wel", stemKey(louder, takes, "drm") !== stemKey(live, takes, "drm"), true);
  // Een plug-in van anderen: gaat mee met bestand, id en toestand; uitgezet niet.
  const plug = newPluginEffect({ format: "clap", path: "/p/Verb.clap", id: "com.x.verb", name: "Verb", vendor: "X" });
  plug.state = "AAEC";
  const off2 = newPluginEffect({ format: "clap", path: "/p/Off.clap", id: "com.x.off", name: "Off", vendor: "X" });
  off2.bypass = true;
  const withPlug: SongData = { ...live, tracks: live.tracks!.map((t) => (t.id === "gtr" ? { ...t, inserts: [plug, off2] } : t)) };
  const pspec = buildSpec({ song: withPlug, takes, audible: () => true, stems: lstems, fx: true });
  check("plug-in in de spec", pspec.tracks.find((t) => t.id === "gtr")?.inserts, [
    { id: plug.id, type: "plugin", params: {}, plugin: { format: "clap", path: "/p/Verb.clap", id: "com.x.verb", state: "AAEC" } },
  ]);
}

// MIDI-sporen: de motor speelt de noten zelf met het instrument van het spoor.
{
  const midi: SongData = {
    key: { tonic: "C", mode: "major" },
    bpm: 120,
    sections: [{ id: "a", name: "A", bars: bars(4) }],
    tracks: [
      { id: "m", name: "Keys", channel: 0, armed: false, volumeDb: -2, pan: 0.3 },
      { id: "p", name: "Pluck", channel: 0, armed: false, instrument: { type: "synth", preset: "pluck" } },
      { id: "v", name: "Plug", channel: 0, armed: false, instrument: { type: "plugin", plugin: { format: "clap", path: "/p/Surge.clap", id: "org.surge", name: "Surge" }, state: "QQ==" } },
    ],
    midiClips: { m: [{ id: "c", start: 1, bars: 1, notes: [{ id: "n", pitch: 60, start: 1, length: 0.5, vel: 90 }] }] },
  };
  check("spoor met MIDI is geen stem", stemsNeeded(midi, new Set(), true), []);
  // Eén soort spoor: zonder blokken en zonder instrument een gewoon audiospoor.
  const plain = buildSpec({ song: { ...midi, midiClips: {} }, takes: [], audible: () => true, stems: {}, fx: true });
  check("zonder MIDI geen instrument", [plain.tracks[0].instrument, plain.tracks[0].notes], [undefined, undefined]);
  // Van 0.39.0: kind "midi" wordt bij openen een gewoon spoor met een instrument.
  const old = { tracks: [{ id: "x", name: "MIDI", channel: 0, armed: false, kind: "midi" as const }] };
  check("oud MIDI-spoor wordt gewoon", [adoptMidiKind(old), old.tracks[0].kind, (old.tracks[0] as { instrument?: unknown }).instrument], [true, undefined, { type: "synth", preset: "keys" }]);
  const ms = buildSpec({ song: midi, takes: [], audible: () => true, stems: {}, fx: true });
  const mt = ms.tracks.find((t) => t.id === "m");
  check("MIDI-noten in seconden", mt?.notes, [{ start: 2.5, length: 0.25, pitch: 60, vel: 90 }]);
  check("zonder instrument: Keys", [mt?.instrument, mt?.volumeDb, mt?.pan, mt?.regions.length], [{ type: "synth", preset: "keys" }, -2, 0.3, 0]);
  check("preset gaat mee", ms.tracks.find((t) => t.id === "p")?.instrument, { type: "synth", preset: "pluck" });
  check("instrument-plug-in gaat mee met zijn toestand", ms.tracks.find((t) => t.id === "v")?.instrument, { type: "plugin", plugin: { format: "clap", path: "/p/Surge.clap", id: "org.surge", state: "QQ==" } });
}

// Drums als instrument (0.55.0): een oud drumspoor wordt een gewoon spoor met de drumkit, met precies
// dezelfde spec; een spoor kan regions, MIDI-blokken en patroonblokken samen hebben; een ander instrument
// krijgt de patronen als GM-noten.
{
  const kit = defaultKit("Beat");
  const base = (tracks: SongData["tracks"]): SongData => ({
    key: { tonic: "C", mode: "major" },
    bpm: 120,
    sections: [{ id: "a", name: "A", bars: bars(4) }],
    tracks,
    drumClips: { d: [{ id: "c", patternId: kit.patterns[0].id, start: 1, bars: 1 }] },
  });
  const oldSong = base([{ id: "d", name: "Drums", channel: 0, armed: false, kind: "drums", drums: kit, volumeDb: -6, pan: 0.2, inserts: [newEffect("comp")] }]);
  const st = { d: { sampleId: "S-d", start: 2, length: 1 } };
  for (const fx of [false, true]) {
    const before = buildSpec({ song: oldSong, takes: [], audible: () => true, stems: st, fx });
    const opened = structuredClone(oldSong);
    check(`oud drumspoor wordt omgezet (fx ${fx})`, [adoptDrumKind(opened), opened.tracks![0].kind, opened.tracks![0].instrument, opened.regions?.d], [true, undefined, { type: "drums" }, []]);
    const after = buildSpec({ song: opened, takes: [], audible: () => true, stems: st, fx });
    // Zelfde velden in dezelfde volgorde (de inserts hebben een eigen id, die blijft gelijk).
    check(`omgezet drumspoor: zelfde spec (fx ${fx})`, JSON.stringify(after), JSON.stringify(before));
    check(`omgezet drumspoor is een stem (fx ${fx})`, stemsNeeded(opened, new Set(), fx), ["d"]);
  }
  check("zelfde afdruk voor en na omzetten", stemKey((() => { const o = structuredClone(oldSong); adoptDrumKind(o); return o; })(), [], "d", [], true), stemKey(oldSong, [], "d", [], true));
  // Patroonblokken zonder gekozen instrument: de kit.
  const auto = base([{ id: "d", name: "Beat", channel: 0, armed: false, drums: kit }]);
  check("patroonblokken zonder instrument spelen de kit", [instrumentOf(auto.tracks![0], auto), stemsNeeded(auto, new Set(), true)], [{ type: "drums" }, ["d"]]);
  // De kit met eigen regions: die speelt de motor zelf, de stem komt erbij.
  const mixed: SongData = { ...auto, regions: { d: [{ id: "r", takeId: "t1", start: 0, offset: 0, length: 1, fadeIn: 0, fadeOut: 0 }] } };
  const mspec = buildSpec({ song: mixed, takes: [take("t1", "d")], audible: () => true, stems: st, fx: true });
  check("kit met regions: regions en de stem", mspec.tracks[0].regions.map((r) => [r.takeId, !!r.raw]), [["t1", false], ["S-d", true]]);
  check("kit met regions zonder fx: alles in de stem", buildSpec({ song: mixed, takes: [take("t1", "d")], audible: () => true, stems: st }).tracks[0].regions.map((r) => r.takeId), ["S-d"]);
  check("kit-stem met regions zonder fx kent de regions", stemKey(mixed, [take("t1", "d")], "d") !== stemKey(auto, [], "d"), true);
  check("droge kit-stem niet", stemKey(mixed, [take("t1", "d")], "d", [], true), stemKey(auto, [], "d", [], true));
  // Een plug-in speelt de patronen: geen stem, de slagen als GM-noten (120 bpm: een maat 2 s, een zestiende 0,125 s).
  const plug = base([{ id: "d", name: "EZ", channel: 0, armed: false, drums: kit, instrument: { type: "plugin", plugin: { format: "vst3", path: "/p/EZ.vst3", id: "ez", name: "EZdrummer" } } }]);
  check("plug-in: geen stem", stemsNeeded(plug, new Set(), true), []);
  const ps = buildSpec({ song: plug, takes: [], audible: () => true, stems: {}, fx: true }).tracks[0];
  // Popgroove: kick op 1, 7 en 9, snare op 5 en 13 (accent), hihat elke achtste.
  const n = ps.notes ?? [];
  check("plug-in: eerste slagen", n.slice(0, 3), [
    { start: 2, length: 0.02, pitch: 36, vel: 102 },
    { start: 2, length: 0.02, pitch: 42, vel: 102 },
    { start: 2.25, length: 0.02, pitch: 42, vel: 102 },
  ]);
  check("plug-in: snare met accent op tel 2", n.find((x) => x.pitch === 38), { start: 2.5, length: 0.02, pitch: 38, vel: 127 });
  check("plug-in: aantal slagen (3 kick, 2 snare, 8 hihat)", n.length, 13);
  // Een MIDI-blok op hetzelfde spoor gaat er tussendoor, op volgorde.
  const both: SongData = { ...plug, midiClips: { d: [{ id: "m", start: 0, bars: 1, notes: [{ id: "x", pitch: 49, start: 0, length: 1, vel: 80 }] }] } };
  const bn = buildSpec({ song: both, takes: [], audible: () => true, stems: {}, fx: true }).tracks[0].notes ?? [];
  check("MIDI-blok en patroon samen", [bn.length, bn[0]], [14, { start: 0, length: 0.5, pitch: 49, vel: 80 }]);
  check("export via de motor bij een plug-in met patronen", [usesMidi(plug), usesMidi(auto)], [true, false]);
}

// Freeze (docs/offline.md): een bevroren spoor speelt zijn take in plaats van zijn keten; fader,
// pan, fase, lijnen en sends blijven. Verandert er iets aan wat erin ging, dan klinkt het weer live.
{
  const fsong: SongData = {
    key: { tonic: "C", mode: "major" },
    bpm: 120,
    sections: [{ id: "a", name: "A", bars: bars(4) }],
    tracks: [
      { id: "v", name: "Vocal", channel: 0, armed: false, volumeDb: -2, pan: 0.3, phase: true, inserts: [newEffect("reverb")], sends: [{ id: "s1", to: "x", db: -6 }], automation: { volume: [{ at: 0, v: -2 }, { at: 2, v: -8 }] } },
      { id: "x", name: "Aux", channel: 0, armed: false },
    ],
    regions: { v: [{ id: "r", takeId: "t1", start: 0, offset: 0, length: 4, fadeIn: 0, fadeOut: 0 }] },
  };
  const ftakes = [take("t1", "v")];
  const live = buildSpec({ song: fsong, takes: ftakes, audible: () => true, stems: {}, fx: true }).tracks[0];
  check("freeze: kan (inserts), aux niet", [canFreeze(fsong, fsong.tracks![0]), canFreeze(fsong, fsong.tracks![1])], [true, false]);
  const key = freezeKey(fsong, fsong.tracks![0]);
  const frozen: SongData = { ...fsong, tracks: [{ ...fsong.tracks![0], freeze: { takeId: "F", key, seconds: 13 } }, fsong.tracks![1]] };
  const fs = buildSpec({ song: frozen, takes: ftakes, audible: () => true, stems: {}, fx: true }).tracks[0];
  check("freeze: de take als ruwe region vanaf nul", fs.regions, [{ takeId: "F", start: 0, offset: 0, length: 13, fadeIn: 0, fadeOut: 0, gainDb: 0, raw: true }]);
  check("freeze: geen inserts, instrument of noten", [fs.inserts, fs.instrument, fs.notes], [undefined, undefined, undefined]);
  check("freeze: fader, pan, fase, volumelijn en send blijven", [fs.volumeDb, fs.pan, fs.invert, fs.volumeAuto, fs.sends], [live.volumeDb, live.pan, live.invert, live.volumeAuto, live.sends]);
  check("freeze: fader en pan horen niet bij de afdruk", freezeKey({ ...frozen, tracks: [{ ...frozen.tracks![0], volumeDb: 4, pan: -1 }, frozen.tracks![1]] }, { ...frozen.tracks![0], volumeDb: 4, pan: -1 }), key);
  const moved: SongData = { ...frozen, regions: { v: [{ id: "r", takeId: "t1", start: 1, offset: 0, length: 4, fadeIn: 0, fadeOut: 0 }] } };
  check("freeze: region verplaatst, dan weer live", frozenOf(moved, moved.tracks![0]), null);
  check("freeze: live met zijn inserts", buildSpec({ song: moved, takes: ftakes, audible: () => true, stems: {}, fx: true }).tracks[0].inserts?.length, 1);
  const tap = tapSpec(buildSpec({ song: fsong, takes: ftakes, audible: () => true, stems: {}, fx: true }), "v");
  check("freeze: tap-spec is alleen het spoor, 0 dB, midden, zonder sends", [tap.tracks.length, tap.tracks[0].volumeDb, tap.tracks[0].pan, tap.tracks[0].invert, tap.tracks[0].sends, tap.tracks[0].volumeAuto, tap.masterDb, tap.masterInserts, tap.clickAudible], [1, 0, 0, false, undefined, undefined, 0, undefined, false]);
  // Een plug-in die zijn toestand opnieuw meldt maakt de freeze niet ongeldig.
  const plugged: SongData = { ...fsong, tracks: [{ ...fsong.tracks![0], inserts: [{ ...newPluginEffect({ format: "clap", path: "/p.clap", id: "p", name: "P", vendor: "" }), id: "pp" }] }, fsong.tracks![1]] };
  const restated: SongData = { ...plugged, tracks: [{ ...plugged.tracks![0], inserts: [{ ...plugged.tracks![0].inserts![0], state: "QUJD" }] }, plugged.tracks![1]] };
  check("freeze: toestand van een plug-in telt niet", freezeKey(restated, restated.tracks![0]), freezeKey(plugged, plugged.tracks![0]));
}

if (failures) {
  console.log(`\n${failures} controle(s) fout.`);
  process.exit(1);
}
console.log("De motor krijgt alles wat de browser laat horen.");
