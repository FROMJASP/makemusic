// Ontbrekende plug-ins (docs/rack.md, src/lib/missingPlugins.ts): opzoeken op formaat en id, overslaan in de motor,
// en vervangers van dezelfde soort. Verwachte waarden met de hand uitgeschreven. npx tsx scripts/verify-missing.ts
import { guessKind, isMissing, localPath, missingLabel, replacements, setKnownPlugins, type KnownPlugin } from "../src/lib/missingPlugins";
import { insertSpecs } from "../src/lib/nativeSpec";
import { timeMap } from "../src/lib/tempoMap";
import type { Effect } from "../src/lib/effects";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

const here: KnownPlugin[] = [
  { format: "clap", id: "com.fabfilter.pro-q.3", path: "/Lib/CLAP/Pro-Q 3.clap", name: "Pro-Q 3", vendor: "FabFilter" },
  { format: "vst3", id: "AAAA", path: "/Users/x/VST3/Surge XT Effects.vst3", name: "Surge XT Effects", vendor: "Surge Synth Team" },
  { format: "au", id: "aufx:bpas:appl", path: "", name: "AUBandpass", vendor: "Apple" },
  { format: "au", id: "aufx:dely:appl", path: "", name: "AUDelay", vendor: "Apple" },
  { format: "vst3", id: "KEQ", path: "/k.vst3", name: "Kirchhoff-EQ", vendor: "Three-Body", features: ["audio-effect"] },
  { format: "vst3", id: "SYN", path: "/s.vst3", name: "EQ Synth", vendor: "X", features: ["instrument"] },
];
const surgeElders = { format: "vst3", id: "AAAA", path: "/Library/Audio/Plug-Ins/VST3/Surge XT Effects.vst3" };
const proq = { format: "vst3", id: "BBBB", path: "/Library/Audio/Plug-Ins/VST3/FabFilter Pro-Q 3.vst3", name: "Pro-Q 3", vendor: "FabFilter" };

check("zonder lijst: het bewaarde pad", localPath(surgeElders, null), surgeElders.path);
check("zonder lijst ontbreekt niets", isMissing(proq, null), false);
check("ander pad op deze computer", localPath(surgeElders, here), "/Users/x/VST3/Surge XT Effects.vst3");
check("Pro-Q 3 als VST3 is er niet", isMissing(proq, here), true);
check("label", missingLabel(proq), "Pro-Q 3 (VST3)");

check("soort uit de naam: EQ", guessKind("Pro-Q 3"), "eq");
check("soort: compressor", guessKind("CLA-76 Compressor"), "comp");
check("soort: galm", guessKind("ValhallaVintageVerb"), "reverb");
check("soort: de-esser voor EQ", guessKind("DeEsser"), "deesser");
check("soort: limiter", guessKind("FabFilter Pro-L 2 Limiter"), "limiter");
check("soort: onbekend", guessKind("Thing"), null);
check("soort uit features", guessKind("Thing", ["audio-effect", "delay"]), "delay");

const r = replacements(proq, here);
check("zelfde plug-in in een ander formaat", r.otherFormat.map((p) => p.format), ["clap"]);
check("van dezelfde soort, zonder instrumenten", r.similar.map((p) => p.name), ["Kirchhoff-EQ"]);
check("ons eigen effect", r.own, "eq");

// De motor: een ontbrekende plug-in valt weg (geluid erlangs), een aanwezige krijgt het pad van hier.
const map = timeMap({ bpm: 120, sections: [{ id: "s", name: "A", bars: [{ chord: null }] }] } as never);
const inserts: Effect[] = [
  { id: "a", type: "plugin", params: {}, plugin: { ...proq } },
  { id: "b", type: "plugin", params: {}, plugin: { ...surgeElders, name: "Surge XT Effects", vendor: "Surge" }, state: "AAEC" },
  { id: "c", type: "delay", params: {} },
];
setKnownPlugins(null);
check("zonder lijst: alles naar de motor zoals altijd", insertSpecs(inserts, undefined, map).map((s) => [s.id, s.plugin?.path ?? null]), [["a", proq.path], ["b", surgeElders.path], ["c", null]]);
setKnownPlugins(here);
check("met lijst: ontbrekend weg, pad van hier", insertSpecs(inserts, undefined, map).map((s) => [s.id, s.plugin?.path ?? null]), [["b", "/Users/x/VST3/Surge XT Effects.vst3"], ["c", null]]);
setKnownPlugins([...here, { format: "vst3", id: "BBBB", path: "/nu/Pro-Q 3.vst3", name: "Pro-Q 3", vendor: "FabFilter" }]);
check("na een scan: weer erin", insertSpecs(inserts, undefined, map).map((s) => s.id), ["a", "b", "c"]);
setKnownPlugins(null);

if (failures) {
  console.error(`${failures} fout(en)`);
  process.exit(1);
}
console.log("ontbrekende plug-ins: alles klopt");
