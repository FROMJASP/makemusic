// Controles voor tab (src/lib/notation/tab.ts, stap 3 van docs/notatie.md). Draait in `pnpm verify:theory`.
// Alles met de hand nagerekend op de hals: standaardstemming E2 A2 D3 G3 B3 E4 = 40 45 50 55 59 64, snaar 1 is de
// hoogste (E4), snaar 6 de laagste (E2).

import { assignTab, positions, stringPitches, type TabNote } from "../src/lib/notation/tab";
import { barEvents } from "../src/lib/notation/rhythm";
import { beamSegments, tabRhythm } from "../src/lib/notation/tabRhythm";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

const STD = stringPitches("standard");
check("standaardstemming, snaar 1 tot 6", STD, [64, 59, 55, 50, 45, 40]);
check("drop D: snaar 6 is D2", stringPitches("dropD")[5], 38);
check("bas, vier snaren: G2 D2 A1 E1", stringPitches("bass4"), [43, 38, 33, 28]);
check("ukelele: A4 E4 C4 G4 (G hoog)", stringPitches("ukulele"), [69, 64, 60, 67]);

// Waar C4 (60) ligt: B-snaar fret 1, G fret 5, D fret 10, A fret 15, lage E fret 20; niet op de hoge E.
check("C4 op de hals", positions(60, STD), [{ s: 2, f: 1 }, { s: 3, f: 5 }, { s: 4, f: 10 }, { s: 5, f: 15 }, { s: 6, f: 20 }]);
check("E2 alleen open op snaar 6", positions(40, STD), [{ s: 6, f: 0 }]);
check("D2 past niet in standaardstemming", positions(38, STD), []);
check("D2 in drop D: snaar 6 open", positions(38, stringPitches("dropD")), [{ s: 6, f: 0 }]);
check("met capo 2 telt de fret vanaf de capo: F#2 is snaar 6 open", positions(42, STD, 2)[0], { s: 6, f: 0 });
check("met capo 2 past E2 niet meer", positions(40, STD, 2), []);
check("bas: G1 op de E-snaar fret 3", positions(31, stringPitches("bass4")), [{ s: 4, f: 3 }]);

const n = (id: string, start: number, pitch: number, tab?: { s: number; f: number }): TabNote => ({ id, start, pitch, ...(tab ? { tab } : {}) });
const tabs = (notes: TabNote[], strings = STD, capo = 0) => {
  const m = assignTab(notes, strings, capo);
  return notes.map((x) => (m.get(x.id) ? `${m.get(x.id)!.s}/${m.get(x.id)!.f}` : "-"));
};

// C majeur in de eerste positie: C3 A-snaar 3, D en E en F op de D-snaar 0 2 3, G en A op de G-snaar 0 2, B en C op de B-snaar 0 1.
check(
  "C-majeurladder in de eerste positie",
  tabs([48, 50, 52, 53, 55, 57, 59, 60].map((p, i) => n(`c${i}`, i, p))),
  ["5/3", "4/0", "4/2", "4/3", "3/0", "3/2", "2/0", "2/1"],
);
// Open E-akkoord: 0 2 2 1 0 0 van laag naar hoog.
check("open E-akkoord", tabs([40, 47, 52, 56, 59, 64].map((p, i) => n(`e${i}`, 0, p))), ["6/0", "5/2", "4/2", "3/1", "2/0", "1/0"]);
// Open C-akkoord: x 3 2 0 1 0.
check("open C-akkoord", tabs([48, 52, 55, 60, 64].map((p, i) => n(`k${i}`, 0, p))), ["5/3", "4/2", "3/0", "2/1", "1/0"]);
// Een akkoord dat niet in één hand past (E2 en E5 met G#5 erbij): wat past krijgt een plek, de rest niet.
check("drie tonen die niet samen kunnen", tabs([n("a", 0, 40), n("b", 0, 88), n("c", 0, 92)]).filter((x) => x === "-").length >= 1, true);
// Hoog op de hals: een lijn op de hoge E rond fret 12 blijft daar (geen sprong naar open snaren).
check("lijn hoog op de hals blijft in positie", tabs([76, 77, 79].map((p, i) => n(`h${i}`, i, p))), ["1/12", "1/13", "1/15"]);
// Zelf gekozen snaar en fret blijven, ook als een andere plek goedkoper was.
check("eigen keuze blijft staan", tabs([n("x", 0, 60, { s: 3, f: 5 })]), ["3/5"]);
// Klopt de eigen keuze niet meer bij de toonhoogte (getransponeerd), dan rekent hij opnieuw.
check("eigen keuze die niet meer klinkt telt niet", tabs([n("x", 0, 62, { s: 3, f: 5 })]), ["2/3"]);
// Twee noten op hetzelfde moment krijgen nooit dezelfde snaar.
check("geen twee noten op een snaar", new Set(tabs([n("a", 0, 59), n("b", 0, 60)]).map((x) => x.split("/")[0])).size, 2);
// Basgitaar: E1 A1 D2 G2 open, dan C2 op de A-snaar fret 3.
check("bas: open snaren en C2", tabs([28, 33, 38, 43, 36].map((p, i) => n(`b${i}`, i, p)), stringPitches("bass4")), ["4/0", "3/0", "2/0", "1/0", "3/3"]);

// Ritme onder de tab (stap 5): waardestrepen uit het aantal per stuk (achtste 1, zestiende 2).
check("twee achtsten: één strook", beamSegments([1, 1]), [{ from: 0, to: 1, level: 1 }]);
check("achtste en twee zestienden", beamSegments([1, 2, 2]), [{ from: 0, to: 1, level: 1 }, { from: 1, to: 2, level: 1 }, { from: 1, to: 2, level: 2 }]);
// Zestiende, achtste, zestiende: de eerste een stompje naar rechts, de laatste naar links.
check("zestiende achtste zestiende", beamSegments([2, 1, 2]), [{ from: 0, to: 1, level: 1 }, { from: 1, to: 2, level: 1 }, { at: 0, level: 2, side: 1 }, { at: 2, level: 2, side: -1 }]);
check("gepunteerde achtste en zestiende", beamSegments([1, 2]), [{ from: 0, to: 1, level: 1 }, { at: 1, level: 2, side: -1 }]);

const BAR = [{ start: 0, len: 4, num: 4, den: 4 }];
const nt = (id: string, start: number, length: number) => ({ id, pitch: 60, start, length });
const rhythm = (ns: ReturnType<typeof nt>[]) => tabRhythm(barEvents(ns, BAR)[0]);
const brief = (r: ReturnType<typeof tabRhythm>) => r.marks.map((m) => `${m.at}:${m.dur}${m.rest ? "r" : ""}:${m.stem}:${m.flags}${m.dot ? "." : ""}`);

// Kwart, twee achtsten, vier zestienden en een kwartrust.
let r = rhythm([nt("a", 0, 1), nt("b", 1, 0.5), nt("c", 1.5, 0.5), nt("d", 2, 0.25), nt("e", 2.25, 0.25), nt("f", 2.5, 0.25), nt("g", 2.75, 0.25)]);
check("kwart, achtsten, zestienden, rust", brief(r), ["0:1:full:0", "1:0.5:full:0", "1.5:0.5:full:0", "2:0.25:full:0", "2.25:0.25:full:0", "2.5:0.25:full:0", "2.75:0.25:full:0", "3:1r:none:0"]);
check(
  "strepen per tel",
  r.beams,
  [
    { from: 1, to: 2, level: 1 },
    { from: 3, to: 4, level: 1 }, { from: 4, to: 5, level: 1 }, { from: 5, to: 6, level: 1 },
    { from: 3, to: 4, level: 2 }, { from: 4, to: 5, level: 2 }, { from: 5, to: 6, level: 2 },
  ],
);
// Halve (kort steeltje), kwart, losse achtste met een vlaggetje, achtste rust.
r = rhythm([nt("a", 0, 2), nt("b", 2, 1), nt("c", 3, 0.5)]);
check("halve, kwart, losse achtste", brief(r), ["0:2:short:0", "2:1:full:0", "3:0.5:full:1", "3.5:0.5r:none:0"]);
check("losse achtste: geen strepen", r.beams, []);
// Hele noot zonder steeltje.
check("hele noot", brief(rhythm([nt("a", 0, 4)])), ["0:4:none:0"]);
// Gepunteerde kwart en een achtste, dan een halve.
check("gepunteerde kwart", brief(rhythm([nt("a", 0, 1.5), nt("b", 1.5, 0.5), nt("c", 2, 2)])), ["0:1.5:full:0.", "1.5:0.5:full:1", "2:2:short:0"]);
// Triool op tel 1: één groep met een 3, dan een kwartrust en een halve rust.
r = rhythm([nt("a", 0, 1 / 3), nt("b", 1 / 3, 1 / 3), nt("c", 2 / 3, 1 / 3)]);
check("triool", [r.tuplets, r.beams], [[{ from: 0, to: 2 }], [{ from: 0, to: 1, level: 1 }, { from: 1, to: 2, level: 1 }]]);
check("rusten na de triool", brief(r).slice(3), ["1:1r:none:0", "2:2r:none:0"]);

if (failures) {
  console.log(`\ntab: ${failures} FOUT`);
  process.exit(1);
}
console.log("tab: alles klopt");
