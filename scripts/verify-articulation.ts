// Controles voor expression maps (src/lib/articulation.ts, stap 8 van docs/pianoroll.md). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { ART_TEMPLATES, articulate, artShort, cleanArtMap, hasArts, parseKey, KEYSWITCH_SEC, type ArtMap } from "../src/lib/articulation";
import { notesInSeconds, type MidiClip, type Note } from "../src/lib/midi";
import { TimeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// Een map met drie soorten wissels: keyswitch, CC, programma en kanaal.
const map: ArtMap = {
  name: "test",
  arts: [
    { id: "sus", name: "Sustain", key: 24 },
    { id: "stc", name: "Staccato", short: "st", key: 26, keyVel: 64 },
    { id: "pz", name: "Pizzicato", cc: { num: 32, v: 56 } },
    { id: "tr", name: "Tremolo", program: 4, ch: 2 },
  ],
};
const n = (start: number, pitch: number, art?: string) => ({ start, length: 0.5, pitch, vel: 100, ...(art ? { art } : {}) });

// ---------------------------------------------------------------- labels en lezen
check("artShort: eigen label, anders de eerste drie letters", map.arts.map(artShort), ["Sus", "st", "Piz", "Tre"]);
check("parseKey: C1 is 24 (C4 is 60), getallen, kruis en mol, onzin", [parseKey("C1"), parseKey("c4"), parseKey("F#2"), parseKey("Bb-1"), parseKey("60"), parseKey("200"), parseKey(""), parseKey("H2")], [24, 60, 42, 10, 60, 127, undefined, undefined]);
check(
  "cleanArtMap: dubbele id weg, waarden in het bereik, kanaal 0 is geen kanaal, keyVel alleen bij een key",
  cleanArtMap({ name: "x", arts: [{ id: "a", name: "A", key: 300, keyVel: 0, ch: 0 }, { id: "a", name: "dubbel" }, { id: "b", name: "B", cc: { num: 200, v: -5 }, keyVel: 90, program: 128 }, { name: "zonder id" }] }),
  { name: "x", arts: [{ id: "a", name: "A", key: 127, keyVel: 1 }, { id: "b", name: "B", cc: { num: 119, v: 0 }, program: 127 }] },
);
check("cleanArtMap: geen lijst is null", cleanArtMap({ name: "x" }), null);
check("hasArts", [hasArts({}), hasArts({ artMap: { name: "", arts: [] } }), hasArts({ artMap: map })], [false, false, true]);
check("templates: Keyswitches op C1 tot F1, CC 32 met vier waarden", [ART_TEMPLATES[0].map().arts.map((a) => a.key), ART_TEMPLATES[1].map().arts.map((a) => a.cc?.v)], [[24, 25, 26, 27, 28, 29], [1, 20, 40, 56]]);

// ---------------------------------------------------------------- wissels
// Zonder map: niets erbij, art eraf.
check("zonder map", articulate([n(0, 60, "stc")], undefined), { notes: [{ start: 0, length: 0.5, pitch: 60, vel: 100 }], ccs: [] });

// Noten 60 (geen art: de eerste, sustain), 62 sustain (geen wissel), 64 staccato (keyswitch 26 met aanslag 64),
// 65 staccato (geen wissel), 67 pizzicato (CC 32 = 56), 69 tremolo (programma 4 op kanaal +2, en de noot op kanaal 2).
const r = articulate([n(0, 60), n(0.5, 62, "sus"), n(1, 64, "stc"), n(1.5, 65, "stc"), n(2, 67, "pz"), n(2.5, 69, "tr")], map);
check("wissels als noten", r.notes.map((x) => [x.start, x.pitch, x.vel, x.length, x.ch ?? 0]), [
  [0, 24, 100, KEYSWITCH_SEC, 0],
  [0, 60, 100, 0.5, 0],
  [0.5, 62, 100, 0.5, 0],
  [1, 26, 64, KEYSWITCH_SEC, 0],
  [1, 64, 100, 0.5, 0],
  [1.5, 65, 100, 0.5, 0],
  [2, 67, 100, 0.5, 0],
  [2.5, 69, 100, 0.5, 2],
]);
// CC 32 op kanaal 0 (soort 0); programma: soort 3 plus kanaal 2 << 4 = 35.
check("wissels als controllers", r.ccs, [[2, 0, 32, 56], [2.5, 35, 0, 4]]);
check("art gaat er altijd af", r.notes.some((x) => "art" in x), false);

// Een akkoord met twee articulaties op dezelfde plek: op toonhoogte, elk zijn wissel vlak ervoor.
const chord = articulate([n(0, 67, "stc"), n(0, 60)], map);
check("akkoord: per noot op toonhoogte", chord.notes.map((x) => x.pitch), [24, 26, 60, 67]);

// Opnieuw bij het begin van een blok: blok twee begint op 2 s met dezelfde articulatie, toch weer de keyswitch.
const again = articulate([n(0, 60, "stc"), n(2, 62, "stc"), n(2.5, 64, "stc")], map, [0, 2]);
check("reset aan het begin van een blok", again.notes.filter((x) => x.pitch === 26).map((x) => x.start), [0, 2]);

// ---------------------------------------------------------------- notesInSeconds neemt art mee als het moet
const tm = new TimeMap({ bpm: 120 }); // een tel is 0,5 s
const N = (id: string, pitch: number, start: number, art?: string): Note => ({ id, pitch, start, length: 1, vel: 90, ...(art ? { art } : {}) });
const clip: MidiClip = { id: "c", start: 1, bars: 1, notes: [N("a", 60, 0, "pz"), N("b", 62, 1)] };
check("notesInSeconds zonder keepArt: geen art", notesInSeconds([clip], tm).map((x) => x.art ?? null), [null, null]);
// Maat 1 begint op 2 s; de tweede noot een tel later.
check("notesInSeconds met keepArt", notesInSeconds([clip], tm, true).map((x) => [x.start, x.art ?? null]), [[2, "pz"], [2.5, null]]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt.`);
  process.exit(1);
}
console.log("articulation: alle controles kloppen.");
