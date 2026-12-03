// Controles voor warp-markers en audio kwantiseren (src/lib/regions.ts, src/lib/audioQuantize.ts,
// docs/quantize.md). Draait in `pnpm verify:theory`. Verwachte waarden met de hand uitgeschreven.

import { constantMap, TimeMap } from "../src/lib/tempoMap";
import { plainTime, regionEnd, elasticWarp, warpOf, unwarpOf, split as splitRegion, trimStart, fileSec, type Region } from "../src/lib/regions";
import { gridTarget, movedTo, cleanMarkers, quantize, clearMarkers, QUANTIZE_DEFAULTS, minStrength, transientsIn } from "../src/lib/audioQuantize";

let failures = 0;
const round = (v: unknown): unknown => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : Array.isArray(v) ? v.map(round) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(round(actual));
  const e = JSON.stringify(round(expected));
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// Warp heen en terug. Markers (bestand, klinkt): (1, 1), (2, 1,5), (3, 3).
{
  const m: [number, number][] = [[1, 1], [2, 1.5], [3, 3]];
  check("warp: voor de eerste schuift mee", warpOf(m, 0.5), 0.5);
  check("warp: tussen 1 en 2 half zo lang", warpOf(m, 1.5), 1.25);
  check("warp: tussen 2 en 3 anderhalf keer", warpOf(m, 2.5), 2.25);
  check("warp: na de laatste", warpOf(m, 4), 4);
  check("warp: terug", [1.25, 2.25, 4, 0.5].map((v) => unwarpOf(m, v)), [1.5, 2.5, 4, 0.5]);
  check("warp: geen markers", [warpOf([], 3), unwarpOf([], 3)], [3, 3]);
}

// Een region met markers. 120 bpm: een tel is 0,5 s, een maat 2 s. Region op maat 1, bestand 0 tot 4 s,
// elastisch op 120. Marker: seconde 1 van het bestand klinkt op 1,25 (een achtste later... 0,25 s is een
// halve tel). Ankers op 0 en 4.
{
  const A = plainTime(constantMap(120));
  const r: Region = { id: "a", takeId: "t", start: 1, offset: 0, length: 4, fadeIn: 0, fadeOut: 0, elastic: { bpm: 120, markers: [[0, 0], [1, 1.25], [4, 4]] } };
  check("markers: lengte blijft (ankers)", regionEnd(r, A), 3);
  // Tijdlijn: 0 tot 1,25 s speelt bestand 0 tot 1; 1,25 tot 4 s speelt 1 tot 4.
  check("markers: warp voor de motor", elasticWarp(A, r), [[0, 0], [1.25, 1], [4, 4]]);
  // Maat 1 tot maat 1,3125 (0,625 s): bestand 0,5 s.
  check("markers: bestand tussen twee plekken", fileSec(A, r, 1, 1.3125), 0.5);
  // Knippen op maat 1,5 (1 s op de tijdlijn): bestand 0,8 s. Rechts begint op 0,8 en klinkt op dezelfde plek.
  const [L, R] = splitRegion([r], "a", 1.5, A, "b");
  check("markers: knippen links", [L.length, regionEnd(L, A)], [0.8, 1.5]);
  check("markers: knippen rechts", [R.start, R.offset, R.length, regionEnd(R, A)], [1.5, 0.8, 3.2, 3]);
  check("markers: rechts zelfde warp", elasticWarp(A, R), [[0, 0.8], [0.25, 1], [3, 4]]);
  // Links bijsnijden tot maat 1,75 (1,5 s op de tijdlijn): bestand 1 + 0,25 x (3/2,75) = 1,272727.
  const T = trimStart(r, 1.75, A);
  check("markers: links bijsnijden", [T.start, T.offset], [1.75, 1 + 0.25 * (3 / 2.75)]);
  check("markers: bijgesneden eind blijft", regionEnd(T, A), 3);
  // Op 60 bpm: alles twee keer zo lang, de markers rekken mee.
  check("markers: op 60 bpm", elasticWarp(plainTime(constantMap(60)), r), [[0, 0], [2.5, 1], [8, 4]]);
  check("markers weghalen", clearMarkers(r).elastic, { bpm: 120 });
}

// Het raster.
{
  const o = { ...QUANTIZE_DEFAULTS, grid: 0.5 };
  check("raster: dichtstbijzijnde achtste", [0.2, 0.3, 1.74, 1.76].map((q) => gridTarget(q, o)), [0, 0.5, 1.5, 2]);
  // Swing 100: oneven achtsten een derde stap later (0,5 + 0,1667 = 0,6667, een triool).
  const s = { ...o, swing: 100 };
  check("raster: swing", [0.6, 0.45, 1.6, 1.3].map((q) => gridTarget(q, s)), [2 / 3, 2 / 3, 5 / 3, 1]);
  // Sterkte 50: halverwege. Venster 50: alleen binnen een kwart achtste (0,125 tel) van het raster.
  check("sterkte 50", movedTo(0.1, { ...o, strength: 50 }), 0.05);
  check("venster: dichtbij telt", movedTo(0.1, { ...o, window: 50 }), 0);
  check("venster: te ver niet", movedTo(0.2, { ...o, window: 50 }), null);
}

// Markers opruimen.
check("opruimen: te dicht en achteruit vallen weg", cleanMarkers([[0, 0], [1, 1.1], [1.002, 1.2], [2, 1.05], [3, 3]]), [[0, 0], [1, 1.1], [3, 3]]);
check("opruimen: te veel uitrekken valt weg", cleanMarkers([[0, 0], [0.1, 0.9], [1, 1]]), [[0, 0], [1, 1]]);

// Kwantiseren. 120 bpm, region op maat 0 met bestand 0 tot 2 s. Aanslagen op 0,26 en 0,74 s (tel 0,52 en
// 1,48): op achtsten naar 0,5 en 1,5 tel, dus te klinken op 0,25 en 0,75 s.
{
  const A = plainTime(constantMap(120));
  const r: Region = { id: "r", takeId: "t", start: 0, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 };
  const o = { ...QUANTIZE_DEFAULTS, grid: 0.5 };
  const q = quantize([{ region: r, onsets: [0.26, 0.74] }], A, o, false).get("r")!;
  check("kwantiseren: markers", q.elastic, { bpm: 120, markers: [[0, 0], [0.26, 0.25], [0.74, 0.75], [2, 2]] });
  check("kwantiseren: lengte blijft", regionEnd(q, A), 1);
  check("kwantiseren: algoritme kiezen", quantize([{ region: r, onsets: [0.26] }], A, o, false, "rhythmic").get("r")!.elastic!.mode, "rhythmic");
  check("kwantiseren: niets te doen laat hem", quantize([{ region: r, onsets: [0.25] }], A, o, false).get("r"), { ...r, elastic: { bpm: 120 } });
  // Opnieuw kwantiseren met 50% gaat van het origineel uit, niet van de vorige keer.
  const h = quantize([{ region: q, onsets: [0.26] }], A, { ...o, strength: 50 }, false).get("r")!;
  check("kwantiseren: opnieuw vanaf het origineel", h.elastic!.markers, [[0, 0], [0.26, 0.255], [2, 2]]);
  // Twee microfoons, de tweede 3 ms later (verder van de trommel), gekoppeld: dezelfde verschuiving.
  // Overhead op maat 0 met bestand 0 tot 2; de kick-microfoon hoort hem op 0,263. Samen: vroegste (0,26) naar
  // 0,25, dus beide 10 ms eerder: overhead 0,26 -> 0,25, kick 0,263 -> 0,253.
  const k: Region = { ...r, id: "k", takeId: "u" };
  const both = quantize([{ region: r, onsets: [0.26] }, { region: k, onsets: [0.263] }], A, o, true);
  check("gekoppeld: overhead", both.get("r")!.elastic!.markers, [[0, 0], [0.26, 0.25], [2, 2]]);
  check("gekoppeld: kick op dezelfde plek in de tijd", both.get("k")!.elastic!.markers, [[0, 0], [0.26, 0.25], [2, 2]]);
  // Los: de kick zou zijn eigen aanslag op het raster zetten (0,263 -> 0,25).
  check("los: kick eigen", quantize([{ region: k, onsets: [0.263] }], A, o, false).get("k")!.elastic!.markers, [[0, 0], [0.263, 0.25], [2, 2]]);
  // Over een tempowissel: 120 tot maat 1, dan 60. Region op maat 1 (tel 4, 2 s), bestand 0 tot 2 s op 60 bpm
  // elastisch (1 s per tel). Aanslag op 0,6 s van het bestand is tel 4,6: op kwarten naar tel 5 = 1 s.
  const C = plainTime(new TimeMap({ bpm: 120, tempos: [{ bar: 1, bpm: 60 }] }));
  const e: Region = { ...r, start: 1, elastic: { bpm: 60 } };
  check("kwantiseren: na een tempowissel", quantize([{ region: e, onsets: [0.6] }], C, { ...o, grid: 1 }, false).get("r")!.elastic!.markers, [[0, 0], [0.6, 1], [2, 2]]);
}

// Gevoeligheid.
{
  check("gevoeligheid: grenzen", [minStrength(0), minStrength(100), minStrength(75)], [1, 0, 0.125]);
  const tr = { t: new Float64Array([0.1, 0.5, 0.9, 1.4]), s: new Float32Array([1, 0.1, 0.5, 0.9]) };
  check("gevoeligheid: zachte vallen weg", transientsIn(tr, 0, 1.2, 75), [0.1, 0.9]);
}

if (failures) {
  console.log(`\naudio kwantiseren: ${failures} fout(en)`);
  process.exitCode = 1;
} else console.log("audio kwantiseren: alles klopt");
