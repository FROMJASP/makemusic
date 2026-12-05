// Het rack (docs/rack.md): volgorde slepen, welk spoor het toont, opslaan in project en workspace.
// Verwachte waarden met de hand uitgeschreven. npx tsx scripts/verify-rack.ts
import { cleanOpens, cleanRack, dropIndex, moveInsert, rackStrip } from "../src/lib/rack";
import { cleanLayout } from "../src/lib/layout";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

const l = ["eq", "comp", "verb", "delay"];
// `to` is de plek in de lijst zoals hij nu is: voor die kolom, of achteraan bij de lengte.
check("eq achter comp", moveInsert(l, 0, 2), ["comp", "eq", "verb", "delay"]);
check("eq achteraan", moveInsert(l, 0, 4), ["comp", "verb", "delay", "eq"]);
check("delay vooraan", moveInsert(l, 3, 0), ["delay", "eq", "comp", "verb"]);
check("verb voor comp", moveInsert(l, 2, 1), ["eq", "verb", "comp", "delay"]);
check("op zijn eigen plek", moveInsert(l, 1, 1), l);
check("vlak erachter is ook zijn eigen plek", moveInsert(l, 1, 2), l);
check("buiten de lijst verandert niets", moveInsert(l, 7, 0), l);
check("het origineel blijft", l, ["eq", "comp", "verb", "delay"]);

// Middens van drie kolommen op 150, 450, 750.
check("landt voor de eerste", dropIndex([150, 450, 750], 100), 0);
check("landt voor de tweede", dropIndex([150, 450, 750], 151), 1);
check("landt achteraan", dropIndex([150, 450, 750], 900), 3);

const exists = (id: string) => ["a", "b", "__master"].includes(id);
check("dicht toont niets", rackStrip({ open: false }, "a", exists), null);
check("volgt het gekozen spoor", rackStrip({ open: true, strip: null }, "b", exists), "b");
check("vast blijft vast", rackStrip({ open: true, strip: "__master" }, "b", exists), "__master");
check("een weggehaald spoor toont niets", rackStrip({ open: true, strip: "x" }, "a", exists), null);
check("niets gekozen toont niets", rackStrip({ open: true }, null, exists), null);

check("rack schoon", cleanRack({ open: true, strip: 3, vertical: "ja", float: { x: 1, y: 2, w: 3, h: NaN }, h: 50 }), { open: true, strip: null, vertical: false, float: null, h: 140 });
check("rack zonder iets", cleanRack(null), undefined);
check("opens standaard", cleanOpens(undefined), { insert: "window", mixer: "view" });
check("opens gezet", cleanOpens({ insert: "rack", mixer: "window", x: 1 }), { insert: "rack", mixer: "window" });
check("opens onzin", cleanOpens({ insert: "<script>", mixer: 4 }), { insert: "window", mixer: "view" });
check("indeling zonder opens blijft zonder", "opens" in cleanLayout({ left: [], right: [] }), false);
check("indeling bewaart opens", cleanLayout({ left: [], right: [], opens: { insert: "rack" } }).opens, { insert: "rack", mixer: "view" });

if (failures) {
  console.error(`${failures} fout(en)`);
  process.exit(1);
}
console.log("rack: alles klopt");
