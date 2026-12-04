// Controles voor tijd invoegen en weghalen (stap 8 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code; daarnaast willekeurige
// tempokaarten en automation-lijnen waarvan de klank voor en na de plek gelijk moet blijven.

import { valueAt, type AutoPoint } from "../src/lib/automation";
import { plainTime, type Region } from "../src/lib/regions";
import type { SongData } from "../src/lib/song";
import { timeMap, TimeMap, type TempoPoint } from "../src/lib/tempoMap";
import {
  insertBars, insertClips, insertMeters, insertPoints, insertRegions, insertTempos, insertTime, mapInsert, mapRemove, RAMP_GAP,
  rangeAfterRemove, removeBars, removeClips, removeMeters, removePoints, removeRegions, removeTempos, removeTime, rippleMarksClose, rippleMarksShift, wholeBars,
} from "../src/lib/timeEdit";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

// ---------------------------------------------------------------- plekken
check("na de plek schuift", mapInsert(5, 2, 3), 8);
check("op de plek schuift (inhoud)", mapInsert(2, 2, 3), 5);
check("op maat 0 blijft een marker", mapInsert(0, 0, 3, true), 0);
check("op maat 0 schuift inhoud", mapInsert(0, 0, 3), 3);
check("ervoor blijft", mapInsert(1.5, 2, 3), 1.5);
check("weg: erna terug", mapRemove(7, 2, 4), 5);
check("weg: erin naar het begin", mapRemove(3, 2, 4), 2);
check("weg: ervoor blijft", mapRemove(1, 2, 4), 1);
check("lus helemaal weg", rangeAfterRemove({ from: 2, to: 3 }, 2, 4), null);
check("lus half weg", rangeAfterRemove({ from: 1, to: 3 }, 2, 4), { from: 1, to: 2 });
check("hele maten", wholeBars(1.2, 2.7), { from: 1, to: 3 });
check("minstens een maat", wholeBars(1.4, 1.45), { from: 1, to: 2 });

// ---------------------------------------------------------------- regions (120 bpm, 4/4: een maat is 2 s)
const rt = plainTime(timeMap({ bpm: 120 }));
let n = 0;
const ctx = { rt, newId: () => `n${++n}` };
const R = (id: string, start: number, length: number, extra: Partial<Region> = {}): Region => ({ id, takeId: "t", start, offset: 0, length, fadeIn: 0.1, fadeOut: 0.1, ...extra });
const brief = (l: Region[]) => l.map((r) => [r.id, r6(r.start), r6(r.offset), r6(r.length), r6(r.fadeIn), r6(r.fadeOut)]);
// a: maat 0 tot 1. b: maat 1 tot 3 (4 s), over de plek 2. c: vanaf maat 3.
const regs = [R("a", 0, 2), R("b", 1, 4), R("c", 3, 2)];
// Invoegen 2 maten op maat 2: b in tweeën (1-2 houdt fade in, 2-3 wordt 4-5 met offset 2 s en fade uit), c naar 5.
check("regions invoegen", brief(insertRegions(regs, 2, 2, ctx)), [["a", 0, 0, 2, 0.1, 0.1], ["b", 1, 0, 2, 0.1, 0], ["n1", 4, 2, 2, 0, 0.1], ["c", 5, 0, 2, 0.1, 0.1]]);
// Vergrendeld blijft heel en schuift niet (begint voor de plek).
check("vergrendeld knipt niet", brief(insertRegions([R("b", 1, 4, { locked: true })], 2, 2, ctx)), [["b", 1, 0, 4, 0.1, 0.1]]);
// Weghalen maat 2 tot 3: b houdt 1-2, rechts was er niets meer van b (b eindigt op 3); c van 3 naar 2.
n = 0;
check("regions weghalen", brief(removeRegions(regs, 2, 3, ctx)), [["a", 0, 0, 2, 0.1, 0.1], ["b", 1, 0, 2, 0.1, 0], ["c", 2, 0, 2, 0.1, 0.1]]);
// Weghalen 1.5 is geen hele maat, maar de functie zelf rekent ook halve: maat 0.5 tot 1.5 uit a en b.
n = 0;
check("regions weghalen over twee", brief(removeRegions(regs, 0.5, 1.5, ctx)), [["a", 0, 0, 1, 0.1, 0], ["b", 0.5, 1, 3, 0, 0.1], ["c", 2, 0, 2, 0.1, 0.1]]);
// Een region die helemaal in het weggehaalde stuk ligt verdwijnt.
check("helemaal weg", brief(removeRegions([R("x", 2, 2)], 2, 3, ctx)), []);

// ---------------------------------------------------------------- blokken
const map44 = timeMap({ bpm: 120 });
n = 0;
const clips = [{ id: "k", start: 1, bars: 3, offset: 0 }, { id: "l", start: 5, bars: 1 }];
check("blok invoegen", insertClips(clips, 2, 2, map44, ctx.newId), [{ id: "k", start: 1, bars: 1, offset: 0 }, { id: "n1", start: 4, bars: 2, offset: 1 }, { id: "l", start: 7, bars: 1 }]);
n = 0;
check("blok weghalen", removeClips(clips, 2, 3, map44, ctx.newId), [{ id: "k", start: 1, bars: 1, offset: 0 }, { id: "n1", start: 2, bars: 1, offset: 2 }, { id: "l", start: 4, bars: 1, offset: 0 }]);

// ---------------------------------------------------------------- automation
const P = (at: number, v: number): AutoPoint => ({ at, v });
// Lijn van 0 dB op maat 0 naar -10 op maat 4. Invoegen 2 op maat 2: op 2 geldt -5, vast tot 4, daarna verder.
check("automation invoegen", insertPoints([P(0, 0), P(4, -10)], 2, 2), [P(0, 0), P(2, -5), P(4, -5), P(6, -10)]);
check("automation alles erna", insertPoints([P(3, 1)], 2, 2), [P(5, 1)]);
// Weghalen 1 tot 3 uit dezelfde lijn: op 1 geldt -2,5, op 3 geldt -7,5: een sprong op 1.
check("automation weghalen", removePoints([P(0, 0), P(4, -10)], 1, 3), [P(0, 0), P(1, -2.5), P(1, -7.5), P(2, -10)]);
// Alleen punten in het stuk: daarna geldt wat op `to` gold.
check("automation punten weg", removePoints([P(0, 1), P(2, 5)], 1, 3), [P(0, 1), P(1, 3), P(1, 5)]);
// Willekeurige lijnen: voor de plek en na de plek dezelfde waarden.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let round = 0; round < 300; round++) {
  const pts = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => P(Math.round(rnd() * 160) / 16, Math.round(rnd() * 40 - 20))).sort((a, b) => a.at - b.at);
  const a = Math.floor(rnd() * 8);
  const k = 1 + Math.floor(rnd() * 3);
  const ins = insertPoints(pts, a, k);
  const rem = removePoints(pts, a, a + k);
  for (let x = 0; x <= 12; x += 0.125) {
    if (x < a && !near(valueAt(ins, x), valueAt(pts, x))) { check(`ins voor ${round} ${x}`, valueAt(ins, x), valueAt(pts, x)); break; }
    if (x >= a && !near(valueAt(ins, x + k), valueAt(pts, x))) { check(`ins na ${round} ${x}`, valueAt(ins, x + k), valueAt(pts, x)); break; }
    if (x > a && x < a + k && pts.some((p) => p.at < a) && pts.some((p) => p.at >= a) && !near(valueAt(ins, x), valueAt(pts, a))) { check(`ins tussen ${round} ${x}`, valueAt(ins, x), valueAt(pts, a)); break; }
    if (x < a && !near(valueAt(rem, x), valueAt(pts, x))) { check(`rem voor ${round} ${x}`, valueAt(rem, x), valueAt(pts, x)); break; }
    if (x > a + k && !near(valueAt(rem, x - k), valueAt(pts, x))) { check(`rem na ${round} ${x}`, valueAt(rem, x - k), valueAt(pts, x)); break; }
  }
}

// ---------------------------------------------------------------- tempo
// 120, op maat 4 naar 90. Invoegen 2 op maat 2: het punt naar 6.
check("tempo invoegen", insertTempos(timeMap({ bpm: 120, tempos: [{ bar: 4, bpm: 90 }] }), 2, 2), [{ bar: 6, bpm: 90 }]);
// Ramp van 120 op 0 naar 80 op maat 4; invoegen 2 op 2: op 2 geldt 100 (lineair per kwartnoot, 4/4), vast tot 4.
check("tempo invoegen in ramp", insertTempos(timeMap({ bpm: 120, tempos: [{ bar: 4, bpm: 80, ramp: true }] }), 2, 2), [{ bar: 2, bpm: 100, ramp: true }, { bar: 4, bpm: 100 }, { bar: 6, bpm: 80, ramp: true }]);
// 120, op 2 naar 100, op 4 naar 80. Weghalen 1 tot 3: op 1 geldt nu 100 (wat op 3 gold), 80 op 2.
check("tempo weghalen", removeTempos(timeMap({ bpm: 120, tempos: [{ bar: 2, bpm: 100 }, { bar: 4, bpm: 80 }] }), 1, 3), [{ bar: 1, bpm: 100 }, { bar: 2, bpm: 80 }]);
// Niets ertussen, zelfde tempo: alleen schuiven.
check("tempo alleen schuiven", removeTempos(timeMap({ bpm: 120, tempos: [{ bar: 4, bpm: 80 }] }), 1, 3), [{ bar: 2, bpm: 80 }]);
// Willekeurige kaarten met ramps: het tempo voor en na de plek blijft hetzelfde.
for (let round = 0; round < 300; round++) {
  const tempos: TempoPoint[] = Array.from({ length: Math.floor(rnd() * 4) }, () => ({ bar: 1 + Math.floor(rnd() * 10), bpm: 60 + Math.round(rnd() * 100), ...(rnd() < 0.5 ? { ramp: true } : {}) }));
  const meters = rnd() < 0.3 ? [{ bar: 3, num: 3, den: 4 }] : [];
  const old = timeMap({ bpm: 120, tempos, meters });
  const a = Math.floor(rnd() * 8);
  const k = 1 + Math.floor(rnd() * 3);
  const ins = new TimeMap({ bpm: 120, tempos: insertTempos(old, a, k), meters: insertMeters(old, a, k) });
  const rem = new TimeMap({ bpm: a === 0 ? old.bpmAt(a + k) : 120, tempos: removeTempos(old, a, a + k), meters: removeMeters(old, a, a + k) });
  for (let x = 0; x <= 14; x += 0.25) {
    if (x < a && !near(ins.bpmAt(x), old.bpmAt(x))) { check(`tempo ins voor ${round} ${x}`, ins.bpmAt(x), old.bpmAt(x)); break; }
    if (x >= a && !near(ins.bpmAt(x + k), old.bpmAt(x))) { check(`tempo ins na ${round} ${x} ${JSON.stringify(tempos)} ${a} ${k}`, ins.bpmAt(x + k), old.bpmAt(x)); break; }
    if (x < a - RAMP_GAP && !near(rem.bpmAt(x), old.bpmAt(x))) { check(`tempo rem voor ${round} ${x} ${JSON.stringify(tempos)} ${a} ${k}`, rem.bpmAt(x), old.bpmAt(x)); break; }
    if (x >= a + k && !near(rem.bpmAt(x - k), old.bpmAt(x))) { check(`tempo rem na ${round} ${x} ${JSON.stringify(tempos)} ${a} ${k}`, rem.bpmAt(x - k), old.bpmAt(x)); break; }
    const m1 = old.meterAt(x);
    if (x >= a && JSON.stringify(ins.meterAt(x + k)) !== JSON.stringify(m1)) { check(`maat ins ${round} ${x}`, ins.meterAt(x + k), m1); break; }
    if (x >= a + k && JSON.stringify(rem.meterAt(x - k)) !== JSON.stringify(m1)) { check(`maat rem ${round} ${x}`, rem.meterAt(x - k), m1); break; }
    if (x < a && JSON.stringify(rem.meterAt(x)) !== JSON.stringify(m1)) { check(`maat rem voor ${round} ${x}`, rem.meterAt(x), m1); break; }
  }
}
// Maatsoort: 3/4 vanaf 3, invoegen op 3 (marker schuift): 3/4 vanaf 5; de nieuwe maten in 4/4.
check("maatsoort invoegen", insertMeters(timeMap({ bpm: 120, meters: [{ bar: 3, num: 3, den: 4 }] }), 3, 2), [{ bar: 5, num: 3, den: 4 }]);
// Weghalen 2 tot 4 met 3/4 vanaf 3: op 2 begint nu 3/4.
check("maatsoort weghalen", removeMeters(timeMap({ bpm: 120, meters: [{ bar: 3, num: 3, den: 4 }] }), 2, 4), [{ bar: 2, num: 3, den: 4 }]);

// ---------------------------------------------------------------- delen
const song = (): SongData => ({
  key: { tonic: "C", mode: "major" } as SongData["key"],
  sections: [
    { id: "A", name: "Verse", bars: [{ chord: "C" }, { chord: "F" }] },
    { id: "B", name: "Chorus", bars: [{ chord: "G" }, { chord: "Am" }] },
  ],
});
const shape = (d: SongData) => d.sections.map((s) => `${s.id}:${s.bars.map((b) => b.chord || "-").join(",")}`);
let d = song();
insertBars(d, 2, 1); // Op het begin van B: achter A, B schuift.
check("maten op een grens", shape(d), ["A:C,F,-", "B:G,Am"]);
d = song();
insertBars(d, 0, 1);
check("maten op 0", shape(d), ["A:-,C,F", "B:G,Am"]);
d = song();
insertBars(d, 3, 2);
check("maten midden in B", shape(d), ["A:C,F", "B:G,-,-,Am"]);
d = song();
removeBars(d, 1, 3); // F en G weg.
check("maten weg over een grens", shape(d), ["A:C", "B:Am"]);
d = song();
removeBars(d, 2, 4);
check("deel helemaal weg", shape(d), ["A:C,F"]);
d = song();
removeBars(d, 0, 4);
check("altijd een maat", d.sections.length === 1 && d.sections[0].bars.length === 1, true);

// ---------------------------------------------------------------- het hele stuk, één keer
d = song();
d.tempos = [{ bar: 3, bpm: 100 }];
d.bpm = 120;
d.regions = { t1: [R("r", 1, 4)] };
d.midiClips = { t2: [{ id: "m", start: 3, bars: 1, notes: [] }] };
d.tracks = [{ id: "t1", name: "Gtr", channel: 0, armed: false, automation: { volume: [P(0, 0), P(4, -8)] } }];
d.notes = [{ id: "ly", name: "Lyrics", doc: { type: "doc", content: [{ type: "paragraph", attrs: { at: 2 } }, { type: "paragraph", attrs: { at: 0 } }] } }];
d.loop = { from: 2, to: 4 };
n = 0;
insertTime(d, 2, 1, { rt, newId: () => `x${++n}` });
check("stuk: regions", brief(d.regions!.t1), [["r", 1, 0, 2, 0.1, 0], ["x1", 3, 2, 2, 0, 0.1]]);
check("stuk: midi", d.midiClips!.t2.map((c) => c.start), [4]);
check("stuk: tempo", d.tempos, [{ bar: 4, bpm: 100 }]);
check("stuk: automation", d.tracks![0].automation!.volume, [P(0, 0), P(2, -4), P(3, -4), P(5, -8)]);
check("stuk: notities", d.notes![0].doc.content!.map((b) => b.attrs!.at), [3, 0]);
check("stuk: lus", d.loop, { from: 3, to: 5 });
check("stuk: delen", shape(d), ["A:C,F,-", "B:G,Am"]);
// En weer weg: alles terug (de knip in de region blijft, die twee stukken sluiten naadloos aan).
removeTime(d, 2, 3, { rt, newId: () => `y${++n}` });
check("terug: regions", brief(d.regions!.t1), [["r", 1, 0, 2, 0.1, 0], ["x1", 2, 2, 2, 0, 0.1]]);
check("terug: tempo", d.tempos, [{ bar: 3, bpm: 100 }]);
check("terug: waarde op 3", valueAt(d.tracks![0].automation!.volume, 3), -6);
check("terug: notities", d.notes![0].doc.content!.map((b) => b.attrs!.at), [2, 0]);
check("terug: delen", shape(d), ["A:C,F", "B:G,Am"]);
// Weghalen vanaf maat 0 met een tempowissel erin: het nieuwe begintempo is wat op `to` gold.
d = song();
d.bpm = 120;
d.tempos = [{ bar: 1, bpm: 90 }];
removeTime(d, 0, 2, { rt, newId: () => "z" });
check("weg vanaf 0: bpm", d.bpm, 90);
check("weg vanaf 0: punten", d.tempos, []);

// ---------------------------------------------------------------- Shuffle: markeringen mee
const shuf = (): SongData => {
  const d = song();
  d.bpm = 120;
  d.tempos = [{ bar: 3, bpm: 100 }];
  d.tracks = [
    { id: "a", name: "A", channel: 0, armed: false, automation: { volume: [P(0, 0), P(4, -8)] } },
    { id: "b", name: "B", channel: 1, armed: false, automation: { volume: [P(2, 5)] } },
  ];
  d.notes = [{ id: "ly", name: "Lyrics", doc: { type: "doc", content: [{ type: "paragraph", attrs: { at: 3 } }] } }];
  return d;
};
// Op dit spoor (a) een halve maat later vanaf 1: alleen de lijn van a, geen tempo, delen of notities.
let sd = shuf();
rippleMarksShift(sd, 1, 0.5, false, ["a"]);
check("shuffle spoor: lijn a", sd.tracks![0].automation!.volume, [P(0, 0), P(1, -2), P(1.5, -2), P(4.5, -8)]);
check("shuffle spoor: lijn b blijft", sd.tracks![1].automation!.volume, [P(2, 5)]);
check("shuffle spoor: tempo blijft", sd.tempos, [{ bar: 3, bpm: 100 }]);
// Op alle sporen een halve maat: tempo en notities mee, delen niet (geen hele maat).
sd = shuf();
rippleMarksShift(sd, 1, 0.5, true, ["a"]);
check("shuffle alles: tempo", sd.tempos, [{ bar: 3.5, bpm: 100 }]);
check("shuffle alles: notitie", sd.notes![0].doc.content![0].attrs!.at, 3.5);
check("shuffle alles: lijn b", sd.tracks![1].automation!.volume, [P(2.5, 5)]);
check("shuffle alles: delen blijven", shape(sd), ["A:C,F", "B:G,Am"]);
// Op alle sporen een hele maat eraf vanaf 2 (een region een maat naar links of korter): delen ook.
sd = shuf();
rippleMarksShift(sd, 3, -1, true, ["a"]);
check("shuffle terug: tempo", sd.tempos, [{ bar: 2, bpm: 100 }]);
check("shuffle terug: delen", shape(sd), ["A:C,F", "B:Am"]);
// Gaten dicht (weghalen in Shuffle), twee gaten op alle sporen: 1-2 en 2,5-3.
sd = shuf();
rippleMarksClose(sd, [{ from: 2.5, to: 3 }, { from: 1, to: 2 }], true, ["a"]);
check("gaten: tempo", sd.tempos, [{ bar: 1.5, bpm: 100 }]);
check("gaten: notitie", sd.notes![0].doc.content![0].attrs!.at, 1.5);
check("gaten: een hele maat weg uit de delen, de halve niet", shape(sd), ["A:C", "B:G,Am"]);
// Lijn van a na de gaten: wat op 4 stond (-8) staat nu op 2,5.
check("gaten: lijn a op het eind", valueAt(sd.tracks![0].automation!.volume, 2.5), -8);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (tijd invoegen en weghalen).`);
  process.exit(1);
}
console.log("Tijd invoegen en weghalen: alle controles kloppen.");
