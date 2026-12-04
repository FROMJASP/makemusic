// Controles voor slip, nudge en Spot (stap 4 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import {
  cleanNudge, clipEndTo, clipStartTo, DEFAULT_NUDGE, formatBars, formatPos, formatSec, nudgeAt, nudgeClip, nudgeClipContent, nudgeClipEdge,
  nudgeContent, nudgeEdge, nudgeLabel, nudgeRegion, parseDur, parseLengthEnd, parsePos, slipRegion, spotOffset, spotRegion, spotRegionEnd,
} from "../src/lib/nudge";
import { plainTime, regionEnd, type Region } from "../src/lib/regions";
import { constantMap, TimeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const near = (name: string, a: number | null, e: number, tol = 1e-9) => check(name, a !== null && Math.abs(a - e) < tol ? e : a, e);

// 120 bpm in 4/4: een maat is 2 s, een tel 0,5 s.
const M = constantMap(120);
const T = plainTime(M);
const r: Region = { id: "r", takeId: "t", start: 2, offset: 1, length: 3, fadeIn: 0, fadeOut: 0 };

// ---------------------------------------------------------------- stappen
near("10 ms verder is 0,005 maat", nudgeAt(M, 2, { v: 10, unit: "ms" }, 1), 2.005);
near("10 ms terug", nudgeAt(M, 2, { v: 10, unit: "ms" }, -1), 1.995);
// Een beeld bij 25 fps is 40 ms = 0,02 maat.
near("een beeld bij 25 fps", nudgeAt(M, 2, { v: 1, unit: "frame" }, 1, 25), 2.02);
near("een zestiende", nudgeAt(M, 2, { v: 1 / 16, unit: "bar" }, 1), 2.0625);
check("label 10 ms", nudgeLabel({ v: 10, unit: "ms" }), "10 ms");
check("label een zestiende", nudgeLabel({ v: 1 / 16, unit: "bar" }), "1/16");
check("label een maat", nudgeLabel({ v: 1, unit: "bar" }), "1 bar");
check("label een beeld", nudgeLabel({ v: 1, unit: "frame" }), "1 frame");
check("vreemde stap wordt de standaard", cleanNudge({ v: -3, unit: "ms" }), DEFAULT_NUDGE);
check("geldige stap blijft", cleanNudge({ v: 0.25, unit: "bar" }), { v: 0.25, unit: "bar" });

// ---------------------------------------------------------------- regions
check("region 100 ms verder", nudgeRegion(r, { v: 100, unit: "ms" }, 1, T).start, 2.05);
check("niet voor maat nul", nudgeRegion({ ...r, start: 0.01 }, { v: 1, unit: "bar" }, -1, T).start, 0);
check("vergrendeld blijft staan", nudgeRegion({ ...r, locked: true }, { v: 1, unit: "bar" }, 1, T).start, 2);
// Slip: het geluid 0,5 s naar rechts betekent eerder in het bestand beginnen (offset 1 wordt 0,5).
check("slip naar rechts", slipRegion(r, 0.5, 10).offset, 0.5);
check("slip naar links", slipRegion(r, -2, 10).offset, 3);
// Bestand van 10 s, region 3 s lang: offset hooguit 7, nooit onder 0.
check("slip niet voor het begin van het bestand", slipRegion(r, 5, 10).offset, 0);
check("slip niet voorbij het eind", slipRegion(r, -20, 10).offset, 7);
check("slip laat plek en lengte", [slipRegion(r, 0.5, 10).start, slipRegion(r, 0.5, 10).length], [2, 3]);
// Een stap van een tel (0,25 maat) is 0,5 s van het bestand.
check("inhoud een tel naar rechts", nudgeContent(r, { v: 0.25, unit: "bar" }, 1, T, 10).offset, 0.5);
check("inhoud 10 ms naar links", Math.round(nudgeContent(r, { v: 10, unit: "ms" }, -1, T, 10).offset * 1e9) / 1e9, 1.01);
// Begin een tel later: begin 2,25, offset 1,5, lengte 2,5; het eind (maat 3,5) blijft.
const s1 = nudgeEdge(r, "start", { v: 0.25, unit: "bar" }, 1, T, 10);
check("begin een tel later", [s1.start, s1.offset, s1.length], [2.25, 1.5, 2.5]);
near("eind blijft", regionEnd(s1, T), 3.5);
// Eind een tel later: 0,5 s langer.
check("eind een tel later", nudgeEdge(r, "end", { v: 0.25, unit: "bar" }, 1, T, 10).length, 3.5);
// Bestand van 4,2 s: vanaf offset 1 is er nog 3,2 s, dus hooguit 3,2 lang.
near("eind niet voorbij het bestand", nudgeEdge(r, "end", { v: 1, unit: "bar" }, 1, T, 4.2).length, 3.2);

// ---------------------------------------------------------------- blokken
const c = { id: "c", start: 4, bars: 2 };
check("blok een tel verder", nudgeClip(c, { v: 0.25, unit: "bar" }, 1, M).start, 4.25);
// De inhoud een tel naar rechts: het patroon begint een tel eerder in (offset -0,25).
check("inhoud van een blok naar rechts", nudgeClipContent(c, { v: 0.25, unit: "bar" }, 1, M), { id: "c", start: 4, bars: 2, offset: -0.25 });
check("en terug: geen offset meer", nudgeClipContent({ ...c, offset: -0.25 }, { v: 0.25, unit: "bar" }, -1, M), c);
// Begin een tel later: start 4,25, 1,75 lang, offset 0,25 (de inhoud blijft liggen).
check("begin van een blok", nudgeClipEdge(c, "start", { v: 0.25, unit: "bar" }, 1, M), { id: "c", start: 4.25, bars: 1.75, offset: 0.25 });
check("eind van een blok", nudgeClipEdge(c, "end", { v: 0.25, unit: "bar" }, -1, M).bars, 1.75);
check("blok niet korter dan een tel", clipEndTo(c, 3).bars, 0.25);
check("begin niet voorbij het eind", clipStartTo(c, 9, M).start, 5.75);

// ---------------------------------------------------------------- Spot
check("plek tonen", formatPos(M, 2.3125), "3.2.240");
check("seconden tonen", formatSec(2.5), "2.50 s");
check("minuten tonen", formatSec(75.25), "1:15.3");
check("lengte in maten", formatBars(M, 0, 1.5), "1.2");
check("lengte met ticks", formatBars(M, 0, 0.0625), "0.0.240");
// Maat 3, tel 2, tick 240: 2 + (1 + 0,25) / 4 = 2,3125.
near("maat.tel.tick", parsePos("3.2.240", 0, M), 2.3125);
near("alleen de maat", parsePos("5", 0, M), 4);
near("met spaties", parsePos("3 2", 0, M), 2.25);
check("tel 5 bestaat niet in 4/4", parsePos("3.5", 0, M), null);
check("maat 0 bestaat niet", parsePos("0", 0, M), null);
// 1:03 is 63 s = 31,5 maat.
near("tijd", parsePos("1:03", 0, M), 31.5);
near("seconden", parsePos("4.5 s", 0, M), 2.25);
near("timecode bij 25 fps", parsePos("00:00:02:05", 0, M, 25), 1.1);
check("beeld 26 bij 25 fps bestaat niet", parsePos("00:00:02:26", 0, M, 25), null);
near("+250 ms vanaf maat 2", parsePos("+250 ms", 2, M), 2.125);
near("-1 maat", parsePos("-1", 2, M), 1);
near("+0.2 (twee tellen)", parsePos("+0.2", 2, M), 2.5);
near("niet voor nul", parsePos("-9", 2, M), 0);
check("onzin", parsePos("abc", 2, M), null);
check("duur in frames", parseDur("12 f", M, 0, 24), { sec: 0.5 });
check("duur met komma", parseDur("1,5s", M, 0), { sec: 1.5 });
// Lengte 3 s vanaf maat 2: eind 3,5. +1 maat vanaf eind 3,5: 4,5. 1.2 = anderhalve maat: eind 3,5.
near("lengte in seconden", parseLengthEnd("3 s", 2, 3, M), 3.5);
near("lengte er een maat bij", parseLengthEnd("+1", 2, 3.5, M), 4.5);
near("lengte in maten", parseLengthEnd("1.2", 2, 3, M), 3.5);
// In 6/8 heeft een maat zes tellen: tel 4 is halverwege.
const six = new TimeMap({ bpm: 120, meters: [{ bar: 0, num: 6, den: 8 }] });
near("6/8: tel 4", parsePos("1.4", 0, six), 0.5);
check("spot verschuift", spotRegion(r, 7).start, 7);
check("spot laat een vergrendelde staan", spotRegion({ ...r, locked: true }, 7).start, 2);
check("spot eind", spotRegionEnd(r, 3, T, 10).length, 2);
check("spot begin in het bestand", spotOffset(r, 2.5, 10).offset, 2.5);
check("spot begin in het bestand begrensd", spotOffset(r, 9, 10).offset, 7);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt`);
  process.exit(1);
}
console.log("slip, nudge en Spot: alles klopt");
