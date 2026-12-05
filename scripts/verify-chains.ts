// Chains als bestand (docs/rack.md, src/lib/chainClean.ts): opschonen van wat binnenkomt (ook kwaad bedoeld), heen
// en terug, laden op een spoor met plug-ins die er wel en niet zijn, en samenvoegen met het account.
// Verwachte waarden met de hand uitgeschreven. npx tsx scripts/verify-chains.ts
import { applyChain, chainFileName, chainFrom, cleanChain, cleanChains, missingIn, readChainFile, writeChainFile, MAX_CHAIN_FILE } from "../src/lib/chainClean";
import { cleanPresetSync, mergePresets } from "../src/lib/presetClean";
import type { TrackSpec } from "../src/lib/song";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)?.slice(0, 300)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

const vox: TrackSpec = {
  id: "vox", name: "Vocal", channel: 0, armed: false,
  inserts: [
    { id: "e1", type: "eq", params: { b1on: 1, b1gain: 3 }, bypass: true },
    { id: "c1", type: "comp", params: { threshold: -20, ratio: 4 }, sidechain: { from: "kick", pre: true }, ab: { on: "b", other: { params: { threshold: -30 } } } },
    { id: "p1", type: "plugin", params: {}, plugin: { format: "vst3", path: "/Library/Audio/Plug-Ins/VST3/Pro-Q 3.vst3", id: "ABCDEF0123", name: "Pro-Q 3", vendor: "FabFilter", version: "3.2" }, state: "AAEC", ara: { archive: "ZZZZ" } },
  ],
  automation: { volume: [{ at: 0, v: -3 }], "fx:c1:threshold": [{ at: 0, v: -20 }] },
};
const kick: TrackSpec = { id: "kick", name: "Kick", channel: 1, armed: false };
const c = chainFrom(vox, [vox, kick], "Lead vocal", false);
check("kop", [c.format, c.v, c.name, c.kind], ["ohmydaw-chain", 1, "Lead vocal", "audio"]);
check("drie inserts", c.inserts.map((i) => i.type), ["eq", "comp", "plugin"]);
check("plug-in zonder pad, wel formaat, id, naam, maker en versie", c.inserts[2].plugin, { format: "vst3", id: "ABCDEF0123", name: "Pro-Q 3", vendor: "FabFilter", version: "3.2" });
check("geen pad of ARA-archief in het bestand", /Plug-Ins|ZZZZ|"ara"/.test(writeChainFile(c)), false);
check("toestand mee", c.inserts[2].state, "AAEC");
check("sidechain op naam", c.inserts[1].sidechain, { fromName: "Kick", pre: true });
check("A/B mee", c.inserts[1].ab, { on: "b", other: { params: { threshold: -30 } } });
check("bypass mee", c.inserts[0].bypass, true);
check("rondgang door het bestand", readChainFile(writeChainFile(c)), c);
check("bestandsnaam", chainFileName('Lead: "vocal"/2'), "Lead- -vocal--2.omdchain");

// Kwaad bedoeld: paden, HTML, code, onzin.
const evil = cleanChain({
  format: "ohmydaw-chain", v: 1, name: "<script>alert(1)</script>‮evil", kind: "audio", extra: "x",
  inserts: [
    { type: "eq", params: { b1gain: 1e9, onzin: 5, b1freq: NaN }, path: "/etc/passwd" },
    { type: "plugin", plugin: { format: "exe", id: "x", path: "/tmp/a.dylib" } },
    { type: "plugin", plugin: { format: "CLAP", id: "com.x.y", name: "Y", vendor: "X", path: "/tmp/y.clap" }, state: "not base64!" },
    { type: "rm -rf", params: {} },
    "string",
    { type: "comp", params: {}, sidechain: { fromName: "Kick", from: "id-van-een-ander" }, profile: [1, 2] },
  ],
});
check("naam zonder tags en richtingstekens", evil?.name, "scriptalert(1)/scriptevil");
check("onbekende soorten en kapotte plug-ins weg", evil?.inserts.map((i) => i.type), ["eq", "plugin", "comp"]);
check("getallen binnen bereik, onbekende sleutels weg", Object.keys(evil?.inserts[0].params ?? {}), ["b1gain"]);
check("b1gain begrensd", (evil?.inserts[0].params.b1gain ?? 0) <= 30, true);
check("geen pad op een insert", "path" in (evil?.inserts[0] ?? {}), false);
check("plug-in: formaat klein, geen pad, geen kapotte toestand", evil?.inserts[1], { type: "plugin", params: {}, plugin: { format: "clap", id: "com.x.y", name: "Y", vendor: "X" } });
check("sidechain alleen op naam, profiel van verkeerde lengte weg", evil?.inserts[2], { type: "comp", params: {}, sidechain: { fromName: "Kick" } });
check("geen chain: ander formaat", cleanChain({ format: "reaper", v: 1, inserts: [{ type: "eq", params: {} }] }), null);
check("geen chain: leeg", cleanChain({ format: "ohmydaw-chain", v: 1, inserts: [] }), null);
check("geen chain: geen JSON", readChainFile("{nope"), null);
check("geen chain: te groot", readChainFile(" ".repeat(MAX_CHAIN_FILE + 1)), null);

// MIDI-effecten alleen van een instrumentspoor.
const inst = chainFrom({ ...vox, midiFx: [{ id: "a", type: "arp", p: { rate: 2, octaves: 9 } }] }, [vox], "Arp", true);
check("instrument: MIDI-effecten mee, begrensd", inst.midiFx, [{ id: "m1", type: "arp", p: { rate: 2, octaves: 4 } }]);
check("audio: geen MIDI-effecten", "midiFx" in chainFrom({ ...vox, midiFx: [{ id: "a", type: "arp", p: {} }] }, [vox], "x", false), false);

// Laden op een ander spoor: Pro-Q is er niet (leeg pad), de sidechain vindt Kick op naam.
let n = 0;
const id = () => `n${++n}`;
const gtr: TrackSpec = { id: "gtr", name: "Guitar", channel: 2, armed: false, inserts: [{ id: "old", type: "delay", params: {} }], automation: { volume: [{ at: 0, v: 0 }], "fx:old:time": [{ at: 0, v: 1 }] } };
const kick2: TrackSpec = { id: "k2", name: "Kick", channel: 3, armed: false };
const rep = applyChain(gtr, c, [gtr, kick2], id, "replace", () => null, 10);
check("vervangen: nieuwe id's", rep.inserts?.map((e) => e.id), ["n1", "n2", "n3"]);
check("ontbrekende plug-in: leeg pad, naam en toestand blijven", [rep.inserts?.[2].plugin?.path, rep.inserts?.[2].plugin?.name, rep.inserts?.[2].state], ["", "Pro-Q 3", "AAEC"]);
check("sidechain gevonden op naam", rep.inserts?.[1].sidechain, { from: "k2", pre: true });
check("automation van de oude inserts weg, volume blijft", Object.keys(rep.automation ?? {}), ["volume"]);
n = 0;
const app = applyChain(gtr, c, [gtr], id, "append", (p) => (p.id === "ABCDEF0123" ? "/hier/Pro-Q 3.vst3" : null), 10);
check("toevoegen: achter de delay", app.inserts?.map((e) => e.type), ["delay", "eq", "comp", "plugin"]);
check("aanwezige plug-in: pad van deze computer", app.inserts?.[3].plugin?.path, "/hier/Pro-Q 3.vst3");
check("geen Kick: geen sidechain", "sidechain" in (app.inserts?.[2] ?? {}), false);
check("toevoegen laat automation staan", Object.keys(app.automation ?? {}), ["volume", "fx:old:time"]);
check("hoogstens zoveel inserts", applyChain(gtr, c, [gtr], id, "append", () => null, 2).inserts?.length, 2);
check("ontbrekend in een chain", missingIn(c, () => false), ["Pro-Q 3 (VST3)"]);

// Opslag met het account: samen met de presets, weggooien telt overal.
const a = cleanPresetSync({ own: [], chains: [{ id: "x1", name: "Lead", chain: c }], deleted: [] });
const b = cleanPresetSync({ own: [], chains: [{ id: "x2", name: "Drums", chain: c }], deleted: ["x1"] });
check("samenvoegen", mergePresets(a, b).chains?.map((p) => p.id), ["x2"]);
check("lijst schoon: naam van de lijst wint", cleanChains([{ id: "y", name: " Mijn chain ", chain: c }])[0].chain.name, "Mijn chain");

if (failures) {
  console.error(`${failures} fout(en)`);
  process.exit(1);
}
console.log("chains: alles klopt");
