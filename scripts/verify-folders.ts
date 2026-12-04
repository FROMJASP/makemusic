// Track folders (docs/folders.md): een map klapt in, dempt en soleert zijn leden, maar is geen bus. Tegen waarden die met
// de hand zijn uitgeschreven. npx tsx scripts/verify-folders.ts
import { folderOf, isBox, withFolders } from "../src/lib/folders";
import { buildSpec } from "../src/lib/nativeSpec";
import { audibleOf, canKey, canSend, sendTargetSet } from "../src/lib/sends";
import type { SongData, TrackSpec } from "../src/lib/song";
import { moveTo, orderOf } from "../src/lib/trackOrder";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

// Sporen: map F met a en b, groep G met c, los spoor d.
const T = (t: Partial<TrackSpec>): TrackSpec => ({ name: t.id!, channel: 0, armed: false, ...t }) as TrackSpec;
const tracks = [
  T({ id: "F", kind: "folder" }),
  T({ id: "a", group: "F" }),
  T({ id: "b", group: "F" }),
  T({ id: "G", kind: "group" }),
  T({ id: "c", group: "G" }),
  T({ id: "d" }),
];
const song = { title: "t", bpm: 120, sections: [{ name: "A", bars: [{ chords: [] }, { chords: [] }] }], tracks } as unknown as SongData;

check("map en groep zijn allebei een doos", tracks.map((t) => isBox(t)), [true, false, false, true, false, false]);
check("map van een spoor", tracks.map((t) => folderOf(tracks, t)), [null, "F", "F", null, null, null]);

// Demp en solo: de map geeft het door aan a en b, niet aan c of d.
check("map gedempt", withFolders(tracks, { F: true } as Record<string, boolean>, {}).mute, { F: true, a: true, b: true });
check("map solo", withFolders(tracks, {}, { F: true } as Record<string, boolean>).solo, { F: true, a: true, b: true });
const none = {};
check("zonder mappen dezelfde objecten", withFolders(tracks, none, none).mute === none, true);

const heard = (mute: Record<string, boolean>, solo: Record<string, boolean>) => ["a", "b", "c", "d"].filter(audibleOf(song, mute, solo));
check("niets", heard({}, {}), ["a", "b", "c", "d"]);
check("map gedempt: a en b stil", heard({ F: true }, {}), ["c", "d"]);
check("map solo: alleen a en b", heard({}, { F: true }), ["a", "b"]);
// Solo op de map, maar b zelf gedempt: b blijft stil (zoals een lid van een groep in solo).
check("map solo, b gedempt", heard({ b: true }, { F: true }), ["a"]);
// Groep in solo: c klinkt (zijn groep G staat solo), de map niet.
check("groep solo", heard({}, { G: true }), ["c"]);

// De lijst: F met a en b eronder, G met c, dan d. Ingeklapte map: a en b verborgen.
const rows = (list: TrackSpec[]) => orderOf(list).map((o) => `${o.tr.id}${o.depth}${o.hidden ? "h" : ""}`);
check("volgorde", rows(tracks), ["F0", "a1", "b1", "G0", "c1", "d0"]);
check("ingeklapt", rows(tracks.map((t) => (t.id === "F" ? { ...t, collapsed: true } : t))), ["F0", "a1h", "b1h", "G0", "c1", "d0"]);
// d naar plek 1 van de zichtbare rijen zonder d (F a b G c): tussen F en a, dus in de map.
check("d in de map slepen", moveTo(tracks, "d", 1).find((t) => t.id === "d")?.group, "F");
// a naar het eind (plek 5 van F b G c d): na d, uit de map.
check("a uit de map slepen", "group" in moveTo(tracks, "a", 5).find((t) => t.id === "a")!, false);
// De map verslepen neemt a en b mee: F naar het eind (plek 3 van G c d).
check("map met leden verslepen", rows(moveTo(tracks, "F", 3)), ["G0", "c1", "d0", "F0", "a1", "b1"]);

// Geen bus: geen send of sleutel naar of van een map.
check("sends: wel G, niet F", [...sendTargetSet(song, "d")].sort(), ["G", "a", "b", "c"]);
check("canSend naar een map", canSend(song, "d", "F"), false);
check("sleutel van een map", canKey(song, "d", "F"), false);
check("sleutel van een lid", canKey(song, "d", "a"), true);

// De motor: a en b spelen in de master (geen bus), c in G; de map is een stil spoor zonder regions.
const spec = buildSpec({ song, takes: [], stems: {}, audible: () => true, fx: true });
const of = (id: string) => spec.tracks.find((t) => t.id === id);
check("motor: lid van een map in de master", [of("a")?.bus ?? null, of("b")?.bus ?? null], [null, null]);
check("motor: lid van een groep in de groep", of("c")?.bus, "G");
check("motor: map geen bus, stil", [of("F")?.isBus ?? false, of("F")?.regions.length ?? 0], [false, 0]);

console.log(failures ? `${failures} FOUT` : "Track folders: alle controles kloppen.");
process.exit(failures ? 1 : 0);
