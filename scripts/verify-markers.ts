// Markers (docs/markers.md): markers.ts, tijd invoegen en weghalen, de arranger, tegen waarden die met de hand zijn
// uitgeschreven. npx tsx scripts/verify-markers.ts
import { moveSection } from "../src/lib/arranger";
import { addMarker, cleanMarkers, freeNumber, markerByNum, markerColor, MARKER_PALETTE, nextMarker, numberByPosition, prevMarker, renumber, type Marker } from "../src/lib/markers";
import { plainTime } from "../src/lib/regions";
import type { SongData } from "../src/lib/song";
import { timeMap } from "../src/lib/tempoMap";
import { insertTime, removeTime, rippleMarksShift } from "../src/lib/timeEdit";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}
const M = (id: string, num: number, at: number, name = `Marker ${num}`): Marker => ({ id, num, at, name });
const brief = (l: readonly Marker[]) => l.map((m) => `${m.id}:${m.num}@${m.at}`);

// Erbij: eerste vrije nummer, op volgorde van plek. 1 en 3 bezet: de nieuwe is 2, staat op 2,5 tussen a (1) en c (4).
const base = [M("a", 1, 1), M("c", 3, 4)];
check("vrij nummer", freeNumber(base), 2);
const added = addMarker(base, 2.5, "b");
check("erbij op volgorde", brief(added.list), ["a:1@1", "b:2@2.5", "c:3@4"]);
check("standaardnaam", added.marker.name, "Marker 2");
check("eigen naam, ingekort en zonder spaties", addMarker([], -3, "x", "  Chorus  ").marker, { id: "x", num: 1, at: 0, name: "Chorus" });

// Ga naar: nummer, niet de plek.
const three = [M("a", 2, 1), M("b", 1, 6), M("c", 3, 3)];
check("marker nummer 1 staat op maat 6", markerByNum(three, 1)?.at, 6);
check("marker nummer 9 bestaat niet", markerByNum(three, 9), null);
check("volgende na 1", nextMarker(three, 1)?.id, "c");
check("volgende na 3,5", nextMarker(three, 3.5)?.id, "b");
check("geen volgende na 6", nextMarker(three, 6), null);
check("vorige voor 3", prevMarker(three, 3)?.id, "a");
check("vorige voor 1", prevMarker(three, 1), null);

// Hernummeren: a krijgt 3, dus c (had 3) krijgt 2.
check("nummer ruilen", brief(renumber(three, "a", 3)), ["a:3@1", "c:2@3", "b:1@6"]);
check("nummer 0 mag niet", brief(renumber(three, "a", 0)), ["a:2@1", "c:3@3", "b:1@6"]);
check("op plek nummeren", brief(numberByPosition(three)), ["a:1@1", "c:2@3", "b:3@6"]);

// Kleur: eigen, anders de kleur van het nummer (nummer 9 is de eerste weer, het palet heeft er 8).
check("kleur van nummer 2", markerColor({ num: 2 }), MARKER_PALETTE[1]);
check("kleur van nummer 9", markerColor({ num: 9 }), MARKER_PALETTE[0]);
check("eigen kleur", markerColor({ num: 2, color: "#123456" }), "#123456");

// Opschonen: dubbel id weg, dubbel nummer krijgt een vrij nummer, plek voor 0 wordt 0, kapotte kleur weg.
check("opschonen", cleanMarkers([
  { id: "a", num: 1, at: 2, name: "A", color: "#ABCDEF" },
  { id: "a", num: 5, at: 3, name: "dubbel id" },
  { id: "b", num: 1, at: -1, name: "", color: "rood" },
  { id: "c", at: "x" },
  "niets",
]), [{ id: "b", num: 2, at: 0, name: "Marker 2" }, { id: "a", num: 1, at: 2, name: "A", color: "#abcdef" }]);

// Tijd invoegen en weghalen schuift markers mee; een marker op maat 0 blijft (zoals notities met een plek).
const song = (markers: Marker[]): SongData => ({
  key: { tonic: "C", mode: "major" } as SongData["key"],
  bpm: 120,
  sections: [
    { id: "A", name: "Intro", bars: [{ chord: "C" }, { chord: "F" }] },
    { id: "B", name: "Verse", bars: [{ chord: "G" }, { chord: "Am" }] },
    { id: "C", name: "Chorus", bars: [{ chord: "Dm" }, { chord: "E" }] },
  ],
  tracks: [],
  markers,
} as unknown as SongData);
let n = 0;
const newId = () => `n${++n}`;
const ctx = (d: SongData) => ({ rt: plainTime(timeMap(d)), newId });
let d = song([M("z", 1, 0), M("p", 2, 2), M("q", 3, 2.5), M("r", 4, 5)]);
insertTime(d, 2, 2, ctx(d));
check("2 maten invoegen op maat 2", brief(d.markers!), ["z:1@0", "p:2@4", "q:3@4.5", "r:4@7"]);
d = song([M("z", 1, 0), M("p", 2, 2), M("q", 3, 2.5), M("r", 4, 5)]);
removeTime(d, 2, 4, ctx(d));
// p en q lagen in het weggehaalde stuk: ze komen op maat 2; r schuift 2 terug naar 3.
check("maat 2 tot 4 weghalen", brief(d.markers!), ["z:1@0", "p:2@2", "q:3@2", "r:4@3"]);
d = song([M("p", 1, 1), M("r", 2, 3.5)]);
rippleMarksShift(d, 2, 0.5, true, []);
check("Shuffle op alle sporen: half een maat later", brief(d.markers!), ["p:1@1", "r:2@4"]);
d = song([M("p", 1, 1), M("r", 2, 3.5)]);
rippleMarksShift(d, 2, 0.5, false, []);
check("Shuffle op één spoor raakt markers niet", brief(d.markers!), ["p:1@1", "r:2@3.5"]);

// Arranger: deel B (maat 2 tot 4) achteraan zetten. Marker v op 2,5 (in B) gaat mee naar 4,5; w op 5 (in C) naar 3.
const rtOf = (x: SongData) => plainTime(timeMap(x));
d = song([M("u", 1, 1), M("v", 2, 2.5), M("w", 3, 5)]);
moveSection(d, 1, 3, false, rtOf, newId, () => "S");
check("deel verplaatst met zijn marker", brief(d.markers!), ["u:1@1", "w:3@3", "v:2@4.5"]);
// Kopie van B vooraan: alles schuift 2 maten op, de kopie van v op 0,5 met een nieuw id en het eerste vrije nummer (4).
n = 0;
d = song([M("u", 1, 1), M("v", 2, 2.5), M("w", 3, 5)]);
moveSection(d, 1, 0, true, rtOf, newId, () => "S");
check("kopie van een deel kopieert zijn marker", brief(d.markers!), ["n1:4@0.5", "u:1@3", "v:2@4.5", "w:3@7"]);

console.log(failures ? `${failures} FOUT` : "alles goed");
process.exit(failures ? 1 : 0);
