// Controles voor de favorieten van de browser (src/lib/collectionClean.ts): labels aan en uit, hernoemen,
// schoonmaken van wat van de server komt en samenvoegen zonder verlies. Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgeschreven.

import { cleanCollSync, itemsWith, mergeColl, renameLabel, toggleLabel, type CollSync } from "../src/lib/collectionClean";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

const empty = cleanCollSync(null);
check("zeven labels", empty.labels.map((l) => `${l.id}:${l.name}`), ["1:Red", "2:Yellow", "3:Green", "4:Teal", "5:Blue", "6:Purple", "7:Gray"]);
check("leeg begint zonder dingen", empty.items, []);

const kick = { key: "f:disk-1/Kick.wav", name: "Kick.wav", kind: "sample" as const, path: "disk-1/Kick.wav" };
const eq = { key: "e:eq", name: "EQ", kind: "device" as const, device: { kind: "fx", fx: "eq" } };
let s = toggleLabel(empty, kick, 1, 100);
check("label 1 op de kick", s.items.map((i) => [i.key, i.labels, i.t]), [["f:disk-1/Kick.wav", [1], 100]]);
s = toggleLabel(s, kick, 3, 200);
check("label 3 erbij, gesorteerd", s.items[0].labels, [1, 3]);
s = toggleLabel(s, kick, 1, 300);
check("label 1 weer weg", s.items[0].labels, [3]);
s = toggleLabel(s, kick, 0, 400);
check("0 haalt alles weg, het ding blijft als merkteken", [s.items.length, s.items[0].labels, s.items[0].t], [1, [], 400]);
s = toggleLabel(s, kick, 2, 400);
check("zelfde tijd: toch nieuwer dan de vorige stand", s.items[0].t, 401);

// Twee computers: A zet label 5 op de EQ, B label 2 op de kick. Samen staan ze er allebei.
const a = toggleLabel(empty, eq, 5, 1000);
const b = toggleLabel(empty, kick, 2, 1100);
const ab = mergeColl(a, b);
check("samenvoegen houdt beide", ab.items.map((i) => [i.key, i.labels]).sort(), [["e:eq", [5]], ["f:disk-1/Kick.wav", [2]]]);
check("samenvoegen is in beide richtingen gelijk", mergeColl(b, a).items.map((i) => i.key).sort(), ab.items.map((i) => i.key).sort());
// Weghalen op A (nieuwer) wint van de oude stand op de server.
const aOff = toggleLabel(ab, eq, 5, 2000);
check("weghalen telt na samenvoegen", itemsWith(mergeColl(ab, aOff), 5), []);
check("een oudere stand zet het niet terug", itemsWith(mergeColl(aOff, ab), 5), []);

// Hernoemen: de nieuwste naam wint, leeg wordt de standaardnaam.
const r1 = renameLabel(empty, 2, "  Drums  ", 50);
check("hernoemen knipt spaties", r1.labels[1].name, "Drums");
check("leeg wordt de standaard", renameLabel(r1, 2, "   ", 60).labels[1].name, "Yellow");
const r2 = renameLabel(empty, 2, "Vox", 70);
check("nieuwste naam wint", mergeColl(r1, r2).labels[1].name, "Vox");
check("nieuwste naam wint ook andersom", mergeColl(r2, r1).labels[1].name, "Vox");

// Schoonmaken van rommel (wat de server of localStorage kan bevatten).
const dirty = cleanCollSync({
  labels: [{ id: 1, name: 5 }, { id: 9, name: "Nope" }, { id: 4, name: "Keys", t: 3, color: "#000" }],
  items: [
    { key: "c:t1", name: "Take 1", kind: "clip", take: "t1", labels: [1, 1, 8, 0, 2.5, 7], t: 5 },
    { key: "c:t1", name: "dubbel", kind: "clip", take: "t1", labels: [2], t: 9 },
    { key: "x", name: "x", kind: "weird", labels: [1], t: 1 },
    { key: "e:bad", name: "bad", kind: "device", labels: [1], t: 1 },
    { key: "", name: "leeg", kind: "clip", labels: [1], t: 1 },
  ],
} as unknown);
check("labels: onbekende id weg, naam geen tekst wordt standaard, kleur vast", dirty.labels.map((l) => [l.id, l.name, l.color]).slice(0, 4), [[1, "Red", "#e5484d"], [2, "Yellow", "#e2c32b"], [3, "Green", "#46a758"], [4, "Keys", "#12a594"]]);
check("dingen: dubbele sleutel, onbekende soort, apparaat zonder inhoud en lege sleutel weg", dirty.items.map((i) => [i.key, i.labels]), [["c:t1", [1, 7]]]);

// Te veel dingen: eerst de merktekens weg, dan de oudste.
const many: CollSync = { labels: empty.labels, items: [] };
for (let i = 0; i < 5002; i++) many.items.push({ key: `e:${i}`, name: String(i), kind: "device", device: { kind: "kit" }, labels: i < 3 ? [] : [1], t: i });
const capped = cleanCollSync(many);
check("hoogstens 5000", capped.items.length, 5000);
check("de merktekens gingen eerst", capped.items.some((i) => !i.labels.length), true);
check("twee van de drie merktekens weg", capped.items.filter((i) => !i.labels.length).length, 1);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt.`);
  process.exit(1);
}
console.log("Favorieten (collections): alle controles kloppen.");
