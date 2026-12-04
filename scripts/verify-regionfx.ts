// Controles voor effecten per region (stap 9e van docs/regions-ux.md). Draait in `pnpm verify:theory`.

import { newEffect } from "../src/lib/effects";
import { heardRegions, type Region } from "../src/lib/regions";
import { hasRegionFx, heardTake, needsRender, regionFxKey } from "../src/lib/regionFx";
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
const eq = newEffect("eq");
const r: Region = { id: "r", takeId: "t", start: 0, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 };
const key = regionFxKey("t", [eq]);
// Zonder keten: niets te doen, klinkt zichzelf.
check("geen keten", [hasRegionFx(r), needsRender(r), heardTake(r).takeId], [false, false, "t"]);
// Keten zonder gerekende take: droog tot hij gerekend is.
check("nog niet gerekend", [needsRender({ ...r, fx: { chain: [eq] } }), heardTake({ ...r, fx: { chain: [eq] } }).takeId], [true, "t"]);
// Gerekend met de goede sleutel: de bewerkte take.
const done = { ...r, fx: { chain: [eq], take: "t-fx", key } };
check("gerekend", [needsRender(done), heardTake(done).takeId], [false, "t-fx"]);
// Een andere id of een kopie (zelfde instellingen) houdt dezelfde sleutel; een andere waarde niet.
check("id telt niet", regionFxKey("t", [{ ...eq, id: "anders" }]), key);
const firstKey = Object.keys(eq.params)[0];
check("waarde telt", regionFxKey("t", [{ ...eq, params: { ...eq.params, [firstKey]: eq.params[firstKey] + 1 } }]) === key, false);
check("ander bestand telt", regionFxKey("u", [eq]) === key, false);
// Overgeslagen effect: alsof hij er niet is; alles overgeslagen: geen keten.
check("bypass", [hasRegionFx({ ...r, fx: { chain: [{ ...eq, bypass: true }] } }), regionFxKey("t", [eq, { ...newEffect("comp"), bypass: true }])], [false, key]);
// Na een wijziging (sleutel klopt niet meer): weer droog.
check("gewijzigd", heardTake({ ...done, fx: { ...done.fx, chain: [newEffect("comp")] } }).takeId, "t");
// heardRegions geeft de bewerkte take door aan motor en export.
const song = { key: { tonic: "C", mode: "major" }, sections: [{ id: "a", name: "A", bars: [{ chord: "" }] }], tracks: [{ id: "s", name: "S", channel: 0, armed: false }], regions: { s: [done] } } as unknown as SongData;
check("heardRegions", heardRegions(song, [], "s", "s").map((x) => x.takeId), ["t-fx"]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (effecten per region).`);
  process.exit(1);
}
console.log("Effecten per region: alle controles kloppen.");
