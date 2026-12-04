// Controles voor kleur, dempen en vergrendelen per region (docs/regions-ux.md, stap 1). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { heardRegions, keepParts, place, plainTime, regionsOf, split, type Region } from "../src/lib/regions";
import { clearRegionsIn } from "../src/lib/rangeEdit";
import { constantMap } from "../src/lib/tempoMap";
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
const R = (id: string, extra: Partial<Region> = {}): Region => ({ id, takeId: "t", start: 0, offset: 0, length: 1, fadeIn: 0, fadeOut: 0, ...extra });
const song = { regions: { a: [R("r1"), R("r2", { mute: true }), R("r3", { locked: true, color: "#e05a4f" })] } } as unknown as SongData;

check("gedempt klinkt niet", heardRegions(song, [], "a", "a").map((r) => r.id), ["r1", "r3"]);
check("maar blijft wel liggen", regionsOf(song, [], "a", "a").map((r) => r.id), ["r1", "r2", "r3"]);
check("kleur en slot gaan mee", heardRegions(song, [], "a", "a")[1], R("r3", { locked: true, color: "#e05a4f" }));
check("leeg spoor", heardRegions(song, [], "b", "a"), []);

// ------------------------------------------------------------ vergrendeld blijft heel
// 120 BPM: een maat is 2 seconden. L ligt op maat 1 tot 3 (4 s), vergrendeld.
const T = plainTime(constantMap(120));
const L = R("L", { start: 1, length: 4, locked: true });
const brief = (l: Region[]) => l.map((r) => [r.id, r.start, r.length]);
check("knippen in een vergrendelde: niets", brief(split([L], "L", 2, T, "n")), [["L", 1, 4]]);
check("knippen in een gewone: wel", brief(split([{ ...L, locked: undefined }], "L", 2, T, "n")), [["L", 1, 2], ["n", 2, 2]]);
check("erbovenop leggen: vergrendeld blijft heel", brief(place([L], R("N", { start: 2, length: 2 }), T)), [["L", 1, 4], ["N", 2, 2]]);
check("tijd weghalen: vergrendeld blijft heel", brief(clearRegionsIn([L], 1.5, 2.5, T, () => "n")), [["L", 1, 4]]);
check("stilte weghalen: vergrendeld blijft heel", brief(keepParts(L, [[0, 1], [3, 4]], T, (i) => `p${i}`)), [["L", 1, 4]]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (regions: kleur, dempen, vergrendelen)`);
  process.exit(1);
}
console.log("regions kleur, dempen, vergrendelen: alles klopt");
