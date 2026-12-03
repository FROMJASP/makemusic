// Controles voor projecttemplates (src/lib/templateClean.ts). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgeschreven.

import { cleanTemplateData, cleanTemplateSync, mergeTemplates, songFromTemplate, templateFromSong } from "../src/lib/templateClean";
import { projectFromForm } from "../src/lib/newProject";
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

const song: SongData = {
  key: { tonic: "D", mode: "minor" },
  bpm: 96,
  sampleRate: 96000,
  sections: [{ id: "a", name: "Verse", lyrics: "la", bars: [{ chord: "Dm" }, { chord: "F" }] }],
  tracks: [
    { id: "g", name: "Bus", channel: 0, armed: false, kind: "group" },
    { id: "v", name: "Vox", channel: 2, armed: true, group: "g", hiddenTakes: ["t1"], sends: [{ id: "s1", to: "r", db: -6 }], inserts: [{ id: "e1", type: "plugin", params: {}, state: "QUJD" }] },
    { id: "r", name: "Verb", channel: 0, armed: false },
    { id: "k", name: "Keys", channel: 0, armed: false, instrument: { type: "synth", preset: "pad" } },
  ],
  regions: { v: [{ id: "x", take: "t1", start: 0, offset: 0, length: 2 } as never] },
  compByTrack: { v: { "0": "t1" } },
  removedTakes: ["t9"],
  clipNames: { t1: "Take" },
  midiClips: { k: [{ id: "m1", start: 0, bars: 2, notes: [] } as never], weg: [] },
  drumClips: {},
  soloSafe: ["r", "__click"],
  studio: { zoom: 3 },
  mix: { masterDb: -3 },
};

// Bewaren: geen opnames, geen studio, sporen niet scherp, geen verborgen takes.
const t = templateFromSong(song, false);
check("template: sleutels", Object.keys(t).sort(), ["bpm", "key", "mix", "sampleRate", "sections", "soloSafe", "tracks"]);
check("template: delen zonder akkoorden", t.sections, [{ name: "Verse", bars: 2 }]);
// Tempo- en maatsoortwisselingen gaan mee, en komen terug in een nieuw project; rommel eruit.
{
  const tm = templateFromSong({ ...song, tempos: [{ bar: 1, bpm: 80, ramp: true }], meters: [{ bar: 1, num: 6, den: 8 }] }, false);
  check("template: tempowisselingen mee", [tm.tempos, tm.meters], [[{ bar: 1, bpm: 80, ramp: true }], [{ bar: 1, num: 6, den: 8 }]]);
  const back = songFromTemplate(cleanTemplateData(JSON.parse(JSON.stringify(tm)))!, { newId: () => "n" });
  check("template: tempowisselingen terug", [back.tempos, back.meters], [[{ bar: 1, bpm: 80, ramp: true }], [{ bar: 1, num: 6, den: 8 }]]);
  check("template: rommel in tempo's eruit", cleanTemplateData({ tracks: [], tempos: [{ bar: "x" }, { bar: 2, bpm: 90 }], meters: [{ bar: 1, num: 3, den: 5 }] })?.tempos, [{ bar: 2, bpm: 90 }]);
}
check("template: niet scherp", t.tracks.map((x) => x.armed), [false, false, false, false]);
check("template: geen verborgen takes", t.tracks[1].hiddenTakes, undefined);
check("template: plug-in-toestand blijft", t.tracks[1].inserts?.[0].state, "QUJD");
check("template: solo safe alleen echte sporen", t.soloSafe, ["r"]);
const tc = templateFromSong(song, true);
check("template met blokken: alleen bestaande sporen", Object.keys(tc.midiClips ?? {}), ["k"]);
check("template met blokken: lege drums niet", tc.drumClips, undefined);

// Een project eruit: nieuwe id's, alles wat ernaar wijst mee.
let n = 0;
const d = songFromTemplate(tc, { newId: () => `n${n++}` });
check("nieuw: id's", d.tracks!.map((x) => x.id), ["n0", "n1", "n2", "n3"]);
check("nieuw: groep wijst mee", d.tracks![1].group, "n0");
check("nieuw: send wijst mee", d.tracks![1].sends, [{ id: "s1", to: "n2", db: -6 }]);
check("nieuw: blokken onder het nieuwe id", Object.keys(d.midiClips ?? {}), ["n3"]);
check("nieuw: solo safe", d.soloSafe, ["n2"]);
check("nieuw: samplerate van het template", d.sampleRate, 96000);
check("nieuw: delen", d.sections.map((x) => [x.name, x.bars.length, x.bars[0].chord]), [["Verse", 2, ""]]);
check("nieuw: geen regions", d.regions, undefined);
check("nieuw: formulier wint samplerate", songFromTemplate(t, { sampleRate: 44100 }).sampleRate, 44100);
// Het template zelf verandert niet als het project verandert.
d.tracks![0].name = "X";
check("nieuw: los van het template", tc.tracks[0].name, "Bus");

// Opschonen.
check("schoon: rommel", cleanTemplateData({ tracks: "x" }), null);
check("schoon: spoor zonder id weg", cleanTemplateData({ tracks: [{ name: "a" }, { id: "b", name: "B", armed: true }] })?.tracks.map((x) => [x.id, x.armed]), [["b", false]]);
check("schoon: verkeerde toonsoort wordt C", cleanTemplateData({ tracks: [], key: { tonic: "H", mode: "major" } })?.key, { tonic: "C", mode: "major" });
check("schoon: tempo begrensd", cleanTemplateData({ tracks: [], bpm: 999 })?.bpm, 300);

// Samenvoegen (twee computers).
const a = { own: [{ id: "1", name: "A", data: t }, { id: "2", name: "B", data: t }], deleted: [] };
const b = { own: [{ id: "3", name: "C", data: t }], deleted: ["2"] };
check("samen: zonder wat weg is", mergeTemplates(a, b).own.map((x) => x.id), ["1", "3"]);
check("samen: weggooien onthouden", mergeTemplates(a, b).deleted, ["2"]);
check("sync: rommel eruit", cleanTemplateSync({ own: [null, { id: "x", name: "X", data: { tracks: [] } }, { id: "y" }], deleted: [1, "z"] }).own.map((x) => x.id), ["x"]);

// Het formulier: met templateData de sporen van het template, niet die van de workspace.
const form = new FormData();
form.set("title", "Mijn stuk");
form.set("sampleRate", "48000");
form.set("starter", "VO");
form.set("templateData", JSON.stringify(t));
const p = projectFromForm(form, "en");
check("formulier: sporen van het template", p?.data.tracks?.map((x) => x.name), ["Bus", "Vox", "Verb", "Keys"]);
check("formulier: samplerate van het formulier", p?.data.sampleRate, 48000);
check("formulier: tempo van het template", p?.data.bpm, 96);
form.delete("templateData");
check("formulier zonder template: workspace", projectFromForm(form, "en")?.data.tracks?.map((x) => x.name), ["VO"]);
form.set("templateData", "{kapot");
check("formulier: kapot template", projectFromForm(form, "en"), null);

if (failures) {
  console.log(`\n${failures} templatecontrole(s) fout`);
  process.exit(1);
}
console.log("templates: alle controles goed");
