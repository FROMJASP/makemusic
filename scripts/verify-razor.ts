// Controles voor razor-gebieden (stap 9b van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// Verwachte waarden met de hand uitgerekend (120 bpm, 4/4: een maat is 2 s).

import { plainTime, type Region } from "../src/lib/regions";
import { timeMap } from "../src/lib/tempoMap";
import { autoRow, cleanAreas, clearPoints, cropPoints, pastePoints, razorClear, razorCopy, razorDuplicate, razorMove, razorPaste, razorSplit, tracksBetween, withArea, type RazorSong } from "../src/lib/razor";
import { valueAt } from "../src/lib/automation";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const map = timeMap({ bpm: 120 });
const rt = plainTime(map);
let n = 0;
const id = () => `n${++n}`;
const R = (rid: string, start: number, length: number, extra: Partial<Region> = {}): Region => ({ id: rid, takeId: "t", start, offset: 0, length, fadeIn: 0, fadeOut: 0, ...extra });
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const brief = (l: Region[] | undefined) => (l ?? []).map((r) => [r6(r.start), r6(r.offset), r6(r.length)]);
const order = ["a", "b", "c"];

// Gebieden: overlap op hetzelfde spoor wordt één, ander spoor blijft los, leeg valt weg.
check("opruimen", cleanAreas([{ track: "a", from: 1, to: 2 }, { track: "a", from: 1.5, to: 3 }, { track: "b", from: 1, to: 1 }]), [{ track: "a", from: 1, to: 3 }]);
check("sporen ertussen", tracksBetween(order, "c", "a"), ["a", "b", "c"]);
check("erbij", withArea([{ track: "a", from: 0, to: 1 }], ["c"], 3, 2, true), [{ track: "a", from: 0, to: 1 }, { track: "c", from: 2, to: 3 }]);
check("in plaats van", withArea([{ track: "a", from: 0, to: 1 }], ["b"], 2, 3, false), [{ track: "b", from: 2, to: 3 }]);

// Een region van maat 0 tot 4 (8 s) op a, een op b van 1 tot 3.
const song = (): RazorSong => ({ regions: { a: [R("ra", 0, 8)], b: [R("rb", 1, 4)] }, midiClips: { c: [{ id: "m", start: 0, bars: 4 }] } });
// Wissen 1-2 op a en 2-3 op c (gat op b): a in tweeën, b blijft, c in tweeën.
let d = song();
n = 0;
razorClear(d, [{ track: "a", from: 1, to: 2 }, { track: "c", from: 2, to: 3 }], rt, map, id);
check("wissen a", brief(d.regions!.a), [[0, 0, 2], [2, 4, 4]]);
check("wissen b blijft", brief(d.regions!.b), [[1, 0, 4]]);
check("wissen c", d.midiClips!.c.map((c) => [c.start, c.bars]), [[0, 2], [3, 1]]);
// Vergrendeld blijft heel.
d = { regions: { a: [R("x", 0, 8, { locked: true })] } };
razorClear(d, [{ track: "a", from: 1, to: 2 }], rt, map, id);
check("vergrendeld", brief(d.regions!.a), [[0, 0, 8]]);
// Knippen op de randen 1 en 3 van a: drie stukken.
d = song();
razorSplit(d, [{ track: "a", from: 1, to: 3 }], rt, map, id);
check("knippen", brief(d.regions!.a), [[0, 0, 2], [1, 2, 4], [3, 6, 2]]);
// Kopiëren a 1-2 en b 2-3: lengte 2, rijen 0 en 1, plekken vanaf maat 1.
d = song();
const clip = razorCopy(d, [{ track: "a", from: 1, to: 2 }, { track: "b", from: 2, to: 3 }], order, rt, map)!;
check("kopie lengte", clip.length, 2);
check("kopie rijen", clip.rows.map((r) => [r.row, brief(r.regions)]), [[0, [[0, 2, 2]]], [1, [[1, 2, 2]]]]);
// Plakken op maat 6 met b als bovenste spoor: rij 0 op b, rij 1 op c.
n = 0;
const at = razorPaste(d, clip, 6, order, 1, rt, map, id);
check("plakken b", brief(d.regions!.b), [[1, 0, 4], [6, 2, 2]]);
check("plakken c", brief(d.regions!.c), [[7, 2, 2]]);
check("plakken gebieden", at, [{ track: "b", from: 6, to: 8 }, { track: "c", from: 6, to: 8 }]);
// Plakken over iets heen snijdt het bij: op a op maat 1 (over ra heen).
d = song();
razorPaste(d, { length: 1, rows: [{ row: 0, regions: [R("p", 0, 2, { takeId: "u" })], drumClips: [], midiClips: [] }] }, 1, order, 0, rt, map, id);
check("plakken over", d.regions!.a.map((r) => [r.takeId, r6(r.start), r6(r.length)]), [["t", 0, 2], ["u", 1, 2], ["t", 2, 4]]);
// Dupliceren a 0-1 en c 0-1 (b niet): erachter op maat 1, op a en c; de gebieden schuiven mee.
d = { regions: { a: [R("ra", 0, 2)] }, midiClips: { c: [{ id: "m", start: 0, bars: 1 }] } };
const moved = razorDuplicate(d, [{ track: "a", from: 0, to: 1 }, { track: "c", from: 0, to: 1 }], order, rt, map, id);
check("dupliceren a", brief(d.regions!.a), [[0, 0, 2], [1, 0, 2]]);
check("dupliceren b leeg", d.regions!.b, undefined);
check("dupliceren c", d.midiClips!.c.map((c) => [c.start, c.bars]), [[0, 1], [1, 1]]);
check("dupliceren gebieden", moved, [{ track: "a", from: 1, to: 2 }, { track: "c", from: 1, to: 2 }]);

// ---------------------------------------------------------------- verslepen
// a 1-2 twee maten later en een rij lager (naar b): op a een gat, op b het stuk op maat 3.
d = song();
n = 0;
const moved2 = razorMove(d, [{ track: "a", from: 1, to: 2 }], 2, 1, false, order, rt, map, id);
check("verslepen a", brief(d.regions!.a), [[0, 0, 2], [2, 4, 4]]);
check("verslepen b", brief(d.regions!.b), [[1, 0, 4], [3, 2, 2]]);
check("verslepen gebied", moved2, [{ track: "b", from: 3, to: 4 }]);
// Kopiëren met slepen: a blijft heel.
d = song();
razorMove(d, [{ track: "a", from: 1, to: 2 }], 4, 0, true, order, rt, map, id);
// ra (0 tot 4) blijft heel, de kopie ligt op 5 tot 6.
check("kopie slepen", brief(d.regions!.a), [[0, 0, 8], [5, 2, 2]]);
check("kopie slepen: kopie op 5", d.regions!.a.some((r) => r6(r.start) === 5 && r6(r.offset) === 2 && r6(r.length) === 2), true);
check("kopie slepen: origineel heel op 0", d.regions!.a.some((r) => r.start === 0 && r6(r.offset) === 0), true);

// ---------------------------------------------------------------- automation
const L = [{ at: 0, v: 0 }, { at: 1.5, v: 10 }, { at: 4, v: 0 }];
// Wissen 1-2: het punt op 1,5 weg, op 1 en 2 de oude waarden (6,67 en 8).
const cl = clearPoints(L, 1, 2);
check("lijn wissen", cl.map((p) => [p.at, r6(p.v)]), [[0, 0], [1, r6(20 / 3)], [2, 8], [4, 0]]);
check("lijn erbuiten gelijk", [valueAt(cl, 0.5), valueAt(cl, 3)].map(r6), [valueAt(L, 0.5), valueAt(L, 3)].map(r6));
// Uitknippen 1-2: randen plus het punt ertussen, vanaf 0.
check("lijn knippen", cropPoints(L, 1, 2).map((p) => [p.at, r6(p.v)]), [[0, r6(20 / 3)], [0.5, 10], [1, 8]]);
// Neerleggen op een vlakke lijn van 0: ervoor en erna 0, ertussen het stuk.
const pp = pastePoints([{ at: 0, v: 0 }, { at: 8, v: 0 }], [{ at: 0, v: 5 }, { at: 1, v: 9 }], 3);
// Op 4 springt hij terug (twee punten op dezelfde plek), dus vlak ervoor bijna 9.
check("lijn plakken", [valueAt(pp, 2.9), valueAt(pp, 3), valueAt(pp, 3.5), valueAt(pp, 4.5)].map(r6), [0, 5, 7, 0]);
// Razor op de automation-baan van a (volume): wissen, en verslepen naar 5.
const keyOf = () => "volume";
const ds: RazorSong = { tracks: [{ id: "a", automation: { volume: L } }] };
const ord2 = ["a", autoRow("a")];
razorClear(ds, [{ track: autoRow("a"), from: 1, to: 2, key: "volume" }], rt, map, id);
check("razor wist punten", ds.tracks![0].automation!.volume.some((p) => p.at === 1.5), false);
const dm: RazorSong = { tracks: [{ id: "a", automation: { volume: L } }] };
const mv = razorMove(dm, [{ track: autoRow("a"), from: 1, to: 2, key: "volume" }], 4, 0, false, ord2, rt, map, id, keyOf);
check("razor versleept punten", r6(valueAt(dm.tracks![0].automation!.volume, 5.5)), 10);
check("razor gebied op de baan", mv, [{ track: autoRow("a"), from: 5, to: 6, key: "volume" }]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (razor).`);
  process.exit(1);
}
console.log("Razor-gebieden: alle controles kloppen.");
