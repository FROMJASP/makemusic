// Controles voor het radial menu (src/lib/radial.ts). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import { arrowPick, cleanLayout, cleanPlace, DEFAULT_LAYOUT, OFF_ID, onRelease, pickSlot, placeCenter, placeOf, ringOf, slotPos, TAP_MS } from "../src/lib/radial";
import { knownAction } from "../src/lib/radialStore";
import { COMMANDS } from "../src/lib/hotkeys";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// Richting: 0 boven, met de klok mee per 45 graden; y loopt op het scherm naar beneden.
check("recht omhoog", pickSlot(0, -50), 0);
check("rechtsboven", pickSlot(40, -40), 1);
check("rechts", pickSlot(60, 0), 2);
check("rechtsonder", pickSlot(40, 40), 3);
check("recht omlaag", pickSlot(0, 60), 4);
check("linksonder", pickSlot(-40, 40), 5);
check("links", pickSlot(-60, 0), 6);
check("linksboven", pickSlot(-40, -40), 7);
// 22 graden rechts van boven is nog boven; 23 graden is rechtsboven (grens op 22,5).
const at = (deg: number, r = 80) => pickSlot(Math.sin((deg * Math.PI) / 180) * r, -Math.cos((deg * Math.PI) / 180) * r);
check("22 graden: boven", at(22), 0);
check("23 graden: rechtsboven", at(23), 1);
check("-22 graden: boven", at(-22), 0);
check("-23 graden: linksboven", at(-23), 7);
check("dode zone", pickSlot(10, -15), -1);
check("net buiten de dode zone (22 px)", pickSlot(0, -22), 0);

// Plek op de ring, straal 100: boven (0,-100), rechts (100,0), rechtsonder (70,711; 70,711).
check("plek boven", slotPos(0, 100), { x: 0, y: -100 });
check("plek rechts", slotPos(2, 100), { x: 100, y: 0 });
check("plek rechtsonder", slotPos(3, 100), { x: 70.711, y: 70.711 });
check("plek links", slotPos(6, 100), { x: -100, y: 0 });

// De eerste ring: het vaste vak onderaan, de rest vult boven, rechtsboven, rechts, rechtsonder, linksonder, links, linksboven.
check("ring met vast vak", ringOf(["a", "b", "c", "d", "e", "f", "g"], true), ["a", "b", "c", "d", OFF_ID, "e", "f", "g"]);
check("ring met lege vakken", ringOf(["a", "", "c"], true), ["a", null, "c", null, OFF_ID, null, null, null]);
check("te veel vakken vallen weg", ringOf(["1", "2", "3", "4", "5", "6", "7", "8", "9"], true)[7], "7");
check("tweede ring: acht richtingen", ringOf(["1", "2", "3", "4", "5", "6", "7", "8"], false), ["1", "2", "3", "4", "5", "6", "7", "8"]);

// Pijltjes.
const ring = ["a", null, "c", null, OFF_ID, "e", null, "g"];
check("omhoog naar boven", arrowPick(ring, -1, "Up"), 0);
check("omlaag naar onder", arrowPick(ring, 0, "Down"), 4);
check("rechts vanaf niets: boven", arrowPick(ring, -1, "Right"), 0);
check("rechts slaat lege over", arrowPick(ring, 0, "Right"), 2);
check("links slaat lege over", arrowPick(ring, 0, "Left"), 7);
check("links rond", arrowPick(ring, 2, "Left"), 0);
check("omhoog zonder boven: linksboven", arrowPick([null, "b", null, null, OFF_ID, null, null, "h"], 4, "Up"), 7);
check("omlaag zonder onder: rechtsonder", arrowPick(["a", null, null, "d", null, null, null, null], 0, "Down"), 3);

// Binnen beeld: straal 118, ruimte opzij 198 (een vak is hoogstens 210 breed en staat 12 over zijn plek) en boven/onder 22:
// midden minstens 316 van links en 140 van boven.
check("midden vrij", placeCenter(600, 400, 1400, 900), { x: 600, y: 400 });
check("linksboven in de hoek", placeCenter(5, 5, 1400, 900), { x: 316, y: 140 });
check("rechtsonder in de hoek", placeCenter(1399, 899, 1400, 900), { x: 1084, y: 760 });
check("te klein venster: midden", placeCenter(10, 10, 600, 200), { x: 300, y: 100 });

// Plek.
check("piano roll gaat voor", placeOf({ overRoll: true, selection: true, region: true }), "roll");
check("selectie", placeOf({ overRoll: false, selection: true, region: true }), "range");
check("region", placeOf({ overRoll: false, selection: false, region: true }), "region");
check("playhead", placeOf({ overRoll: false, selection: false, region: false }), "playhead");

// Loslaten.
check("vak gekozen: uitvoeren", onRelease(1000, 3), "run");
check("kort getikt: open laten", onRelease(TAP_MS - 1, -1), "stay");
check("vastgehouden zonder vak: dicht", onRelease(TAP_MS + 1, -1), "close");

// Opschonen: onbekende handelingen weg, hoogstens zeven vakken, een tweede ring hoogstens acht.
check("onbekend weg", cleanPlace([{ id: "cmd:split" }, { id: "cmd:nietsbestaat" }, { id: "x" }, { id: "" }], [], knownAction), [{ id: "cmd:split" }, { id: "" }]);
check("geen lijst: standaard", cleanPlace(null, [{ id: "cmd:split" }], knownAction), [{ id: "cmd:split" }]);
check("hoogstens zeven", cleanPlace(Array.from({ length: 9 }, () => ({ id: "cmd:split" })), [], knownAction).length, 7);
check("tweede ring", cleanPlace([{ id: "group:more", sub: ["cmd:copy", "", "roll:legato", "region:zzz", 5] }], [], knownAction), [{ id: "group:more", sub: ["cmd:copy", "", "roll:legato"] }]);
check("rare groepsnaam", cleanPlace([{ id: "group:<script>", sub: [] }], [], knownAction), [{ id: "group:more", sub: [] }]);
const kapot = cleanLayout({ range: "kapot", roll: [{ id: "roll:quantize" }] }, knownAction);
check("kapotte indeling: standaard per plek", [kapot.range === DEFAULT_LAYOUT.range, kapot.roll], [true, [{ id: "roll:quantize" }]]);

// De standaard gebruikt alleen handelingen die bestaan, en elk commando in de standaard bestaat.
const ids = new Set<string>(COMMANDS.map((c) => c.id));
for (const [place, slots] of Object.entries(DEFAULT_LAYOUT)) {
  check(`standaard ${place}: zeven vakken`, slots.length, 7);
  for (const sl of slots) for (const id of [sl.id, ...(sl.sub ?? [])]) {
    if (id.startsWith("group:")) continue;
    if (!knownAction(id)) check(`standaard ${place}: ${id} bestaat`, false, true);
  }
}
check("radialMenu is een commando", ids.has("radialMenu"), true);

if (failures) {
  console.log(`\n${failures} controle(s) van het radial menu fout`);
  process.exit(1);
}
console.log("Radial menu: alle controles kloppen");
