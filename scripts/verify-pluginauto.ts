// Automation van plug-ins van anderen (docs/automation-modes.md, stap 4b): welke lijnen een plug-in-insert kan hebben en
// hoe ze naar de motor gaan, tegen waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-pluginauto.ts
import { paramsOf, type Automation } from "../src/lib/automation";
import type { Effect } from "../src/lib/effects";
import { insertSpecs } from "../src/lib/nativeSpec";
import { setPluginParams } from "../src/lib/pluginParams";
import { TimeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

const plug = { id: "p1", type: "plugin", params: {}, plugin: { format: "clap", path: "/x.clap", id: "org.x", name: "X" } } as unknown as Effect;
const lanes: Automation = {
  "fx:p1:7": [{ at: 0, v: 0.25 }, { at: 2, v: 1.5 }],
  "fx:p1:abc": [{ at: 0, v: 0.5 }],
  "fx:anders:3": [{ at: 0, v: 0.5 }],
  volume: [{ at: 0, v: -6 }],
};
const keys = (l?: Automation) => paramsOf([plug], true, [], l).map((p) => p.key);

// Zonder gemelde parameters: alleen volume, pan en de lijn met een getal van deze insert (7); "abc" en een ander insert niet.
check("zonder host: lijn van het project blijft kiesbaar", keys(lanes), ["volume", "pan", "fx:p1:7"]);
check("zonder host en lijnen: niets van de plug-in", keys(), ["volume", "pan"]);

// De host meldt 3 (traploos, nu 0,4) en 7 (4 stappen, dus 0, 1/4, ... 1). Volgorde van de host, 7 niet dubbel.
setPluginParams("p1", [
  { id: 3, name: "Cutoff", def: 0.5, value: 0.4, steps: 0 },
  { id: 7, name: "Mode", def: 0, value: 0.75, steps: 4 },
]);
check("met host: de gemelde parameters", keys(lanes), ["volume", "pan", "fx:p1:3", "fx:p1:7"]);
const cutoff = paramsOf([plug], false, [], lanes).find((p) => p.key === "fx:p1:3")!;
check("cutoff: 0..1, standaard de waarde nu, fijn", [cutoff.min, cutoff.max, cutoff.def, cutoff.step, cutoff.unit], [0, 1, 0.4, 0.001, "%"]);
check("cutoff: halverwege de baan is 0,5", [cutoff.toY(0.5), cutoff.fromY(0.25), cutoff.fromY(2)], [0.5, 0.25, 1]);
check("mode: per stap een kwart", paramsOf([plug], false, [], lanes).find((p) => p.key === "fx:p1:7")!.step, 0.25);

// Naar de motor: 120 bpm in 4/4 is 2 s per maat. Lijn 7 van maat 0 (0,25) naar maat 2 (1,5, begrensd op 1) wordt
// [[0, 0.25], [4, 1]]; "abc" en het andere insert gaan niet mee.
const map = new TimeMap({ bpm: 120 });
const [spec] = insertSpecs([plug], lanes, map);
check("motor: alleen lijnen met een getal, in seconden, begrensd", spec.auto, { "7": [[0, 0.25], [4, 1]] });
check("motor: geen lijnen, geen auto", "auto" in insertSpecs([plug], { volume: [{ at: 0, v: 0 }] }, map)[0], false);
check("motor: uitgezet insert valt weg", insertSpecs([{ ...plug, bypass: true } as Effect], lanes, map).length, 0);

console.log(failures ? `${failures} FOUT` : "Automation van plug-ins: alle controles kloppen.");
process.exit(failures ? 1 : 0);
