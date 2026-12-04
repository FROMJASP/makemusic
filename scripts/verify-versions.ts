// Versies van het project (docs/versions.md): de namen in de lijst, de samenvatting en wat terugzetten doet. Tegen
// waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-versions.ts
import type { SongData } from "../src/lib/song";
import { restoreData, versionLabel, versionSummary } from "../src/lib/versions";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

// Lokale tijd: 4 december 2026, 15:30.
const now = new Date(2026, 11, 4, 15, 30).getTime();
check("vandaag", versionLabel(new Date(2026, 11, 4, 9, 5).getTime(), now), "Today 09:05");
check("gisteren, ook net voor middernacht", versionLabel(new Date(2026, 11, 3, 23, 59).getTime(), now), "Yesterday 23:59");
check("eerder deze maand", versionLabel(new Date(2026, 11, 1, 15, 2).getTime(), now), "1 Dec 15:02");
check("vorige maand", versionLabel(new Date(2026, 10, 30, 8, 0).getTime(), now), "30 Nov 08:00");
check("ander jaar", versionLabel(new Date(2025, 0, 7, 12, 0).getTime(), now), "7 Jan 2025 12:00");
check("1 januari, gisteren over de jaargrens", versionLabel(new Date(2026, 11, 31, 22, 0).getTime(), new Date(2027, 0, 1, 1, 0).getTime()), "Yesterday 22:00");

const T = (id: string, hidden = false) => ({ id, name: id, channel: 0, armed: false, ...(hidden ? { hidden } : {}) });
const old = {
  title: "x", bpm: 100, sections: [],
  tracks: [T("a"), T("b"), T("c", true)],
  regions: { a: [{ id: "1" }, { id: "2" }], b: [{ id: "3" }] },
  studio: { zoom: 1 },
} as unknown as SongData;
check("samenvatting: verborgen spoor telt niet", versionSummary(old), { tracks: 2, regions: 3 });
check("samenvatting leeg", versionSummary({ title: "y", bpm: 120, sections: [] } as unknown as SongData), { tracks: 0, regions: 0 });

const cur = { title: "x", bpm: 120, sections: [], tracks: [T("z")], studio: { zoom: 4 } } as unknown as SongData;
const back = restoreData(cur, old);
check("terugzetten: tempo en sporen uit de versie", [back.bpm, back.tracks?.map((t) => t.id)], [100, ["a", "b", "c"]]);
check("terugzetten: het venster blijft", back.studio, { zoom: 4 });
check("terugzetten zonder studio nu: geen studio", "studio" in restoreData({ ...cur, studio: undefined } as SongData, old), false);
check("de versie zelf blijft gelijk", (old.studio as unknown as { zoom: number }).zoom, 1);

console.log(failures ? `${failures} FOUT` : "Versies: alle controles kloppen.");
process.exit(failures ? 1 : 0);
