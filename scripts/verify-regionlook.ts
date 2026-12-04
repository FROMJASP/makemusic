// Controles voor kleur, dempen en vergrendelen per region (docs/regions-ux.md, stap 1). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { heardRegions, regionsOf, type Region } from "../src/lib/regions";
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

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (regions: kleur, dempen, vergrendelen)`);
  process.exit(1);
}
console.log("regions kleur, dempen, vergrendelen: alles klopt");
