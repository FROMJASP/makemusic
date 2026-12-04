// Controles voor waarschuwingsvoortekens en schuine strepen (src/lib/notation/spell.ts en score.ts, stap 10 van
// docs/notatie.md). Draait in `pnpm verify:theory`. Alles met de hand uitgeschreven.

import { cautionaryInBar, type Spelled } from "../src/lib/notation/spell";
import { buildScore, forcedAcc, type ScoreNoteIn } from "../src/lib/notation/score";
import type { ScoreBar, ScoreSettings } from "../src/lib/notation/rhythm";
import type { Key } from "../src/lib/theory";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const K = (tonic: string, mode: Key["mode"] = "major"): Key => ({ tonic, mode });
const sp = (s: string): Spelled => {
  const m = /^([A-G])(#{0,2}|b{0,2})(-?\d)$/.exec(s)!;
  return { letter: "CDEFGAB".indexOf(m[1]), alter: m[2].startsWith("#") ? m[2].length : -m[2].length, octave: Number(m[3]) };
};
const caut = (bar: string[], key: Key, prev: string[] | null, prevKey: Key | null = key, skip?: boolean[]) =>
  cautionaryInBar(bar.map(sp), key, prev ? prev.map(sp) : null, prev ? prevKey : null, skip);

// De regel zelf.
check("C: F# en dan F in de volgende maat", caut(["F4"], K("C"), ["F#4"]), [true]);
check("ander octaaf: niets", caut(["F5"], K("C"), ["F#4"]), [false]);
check("alleen de eerste F krijgt er een", caut(["G4", "F4", "F4"], K("C"), ["F#4"]), [false, true, false]);
check("G: F in de maat ervoor, dan F# (een kruis tussen haakjes)", caut(["F#4"], K("G"), ["F4"]), [true]);
check("Bb in C, dan B", caut(["B4"], K("C"), ["Bb4"]), [true]);
check("het laatste voorteken van de maat ervoor telt: F# en dan F", caut(["F4"], K("C"), ["F#4", "F4"]), [false]);
check("geen voorteken ervoor: niets", caut(["F4"], K("C"), ["F4", "G4"]), [false]);
check("twee maten terug telt niet (geen maat ervoor)", caut(["F4"], K("C"), null), [false]);
check("dezelfde F# opnieuw: geen waarschuwing (hij krijgt toch een kruis)", caut(["F#4"], K("C"), ["F#4"]), [false]);
check("vervolg van een boog telt als de eerste", caut(["F#4", "F4"], K("C"), ["F#4"], K("C"), [true, false]), [false, false]);

// In de balk: twee maten 4/4 in C.
const bars: ScoreBar[] = [0, 4].map((s) => ({ start: s, len: 4, num: 4, den: 4 }));
const set: ScoreSettings = { q: 0.25, tuplets: false, clean: false, noOverlap: true };
const n = (id: string, pitch: number, start: number, length: number, extra: Partial<ScoreNoteIn> = {}): ScoreNoteIn => ({ id, pitch, start, length, ...extra });
const accs = (notes: ScoreNoteIn[]) =>
  buildScore(notes, bars, () => K("C"), "treble", set)[0].bars.map((b) => b.flatMap((e) => e.heads.map((h) => `${h.id}@${h.step}${h.acc ?? ""}${h.caut ? "()" : ""}${h.slash ? "/" : ""}`)));
// F4 is plek 1 (de eerste ruimte). De F# krijgt een vaste spelling (letter 3, F): dalend naar F zou hij anders Gb zijn.
const fis = { spell: 3 };
check("F#4 in maat 1, F4 in maat 2: herstellingsteken tussen haakjes", accs([n("a", 66, 0, 1, fis), n("b", 65, 4, 1)]), [["a@1#"], ["b@1n()"]]);
check("in de maat zelf blijft het een gewoon herstellingsteken", accs([n("a", 66, 0, 1, fis), n("b", 65, 1, 1)]), [["a@1#", "b@1n"], []]);
// F#4 met een boog over de maatstreep (tel 4 tot tel 6), dan F4: die krijgt een gewoon herstellingsteken.
check("boog over de maatstreep", accs([n("a", 66, 3, 2, fis), n("b", 65, 6, 1)]), [["a@1#"], ["a@1", "b@1n"]]);

// Schuine strepen: C E G op tel 1 en D op tel 2 als strepen (plek 4, geen voortekens), dan F# en F gewoon.
check(
  "schuine strepen",
  accs([n("c", 60, 0, 1, { slash: true }), n("e", 64, 0, 1, { slash: true }), n("g", 67, 0, 1, { slash: true }), n("d", 62, 1, 1, { slash: true }), n("f", 66, 2, 1, fis), n("f2", 65, 3, 1)]),
  [["c@4/", "e@4/", "g@4/", "d@4/", "f@1#", "f2@1n"], []],
);
// Een streep telt niet mee voor voortekens: een F# als streep geeft F4 in de volgende maat geen waarschuwing.
check("streep telt niet mee", accs([n("a", 66, 0, 1, { slash: true }), n("b", 65, 4, 1)]), [["a@4/"], ["b@1"]]);
// Half een streep (C als streep, E niet): gewoon noten.
check("een akkoord is pas een streep als alle noten het zijn", accs([n("c", 60, 0, 1, { slash: true }), n("e", 64, 0, 1)]), [["c@-2", "e@0"], []]);
// Steeltje van een streep: omhoog (de middelste lijn zou anders omlaag geven).
check("steeltje omhoog", buildScore([n("c", 72, 0, 1, { slash: true })], bars, () => K("C"), "treble", set)[0].bars[0][0].down, false);

// Eigen keuze per noot (Note.accShow, notatielijst 3 stap 4). Vier maten 4/4 in C, F4 plek 1, G4 2, A4 3, C5 5, D5 6.
// Maat 1: F#, F (herstellingsteken), G met "show" (een herstellingsteken dat niet hoeft), A tussen haakjes.
// Maat 2: C#5 verborgen; de tweede C#5 krijgt er ook geen (de maat rekent alsof het kruis er stond), D niets.
// Maat 3: F# tussen haakjes (een kruis dat toch al hoort: haakjes erom).
// Maat 4: na de F# van maat 3 zou F een herstellingsteken tussen haakjes krijgen; "show" maakt het een gewoon teken.
const bars4: ScoreBar[] = [0, 4, 8, 12].map((s) => ({ start: s, len: 4, num: 4, den: 4 }));
const own = (notes: ScoreNoteIn[]) =>
  buildScore(notes, bars4, () => K("C"), "treble", set)[0].bars.map((b) => b.flatMap((e) => e.cont ? [] : e.heads.map((h) => `${h.id}@${h.step}${h.acc ?? ""}${h.caut ? "()" : ""}`)));
check(
  "voorteken per noot",
  own([
    n("a", 66, 0, 1, fis),
    n("b", 65, 1, 1),
    n("g", 67, 2, 1, { accShow: "show" }),
    n("h", 69, 3, 1, { accShow: "paren" }),
    n("c1", 73, 4, 1, { accShow: "hide" }),
    n("c2", 73, 5, 1),
    n("d", 74, 6, 1),
    n("f", 66, 8, 1, { ...fis, accShow: "paren" }),
    n("f2", 65, 12, 1, { accShow: "show" }),
    n("f3", 65, 13, 1),
  ]),
  [["a@1#", "b@1n", "g@2n", "h@3n()"], ["c1@5", "c2@5", "d@6"], ["f@1#()"], ["f2@1n", "f3@1"]],
);
// Een boog over de maatstreep naar een andere toonsoort (3/4, C en vanaf maat 4 G). Een losse G#/Ab zonder buren is in
// C een Ab (verlaagde 6), in G een G# (verhoogde 1). Van tel 3 van maat 3 tot tel 1 van maat 4 blijft hij Ab4.
const bars34: ScoreBar[] = [0, 3, 6, 9].map((s) => ({ start: s, len: 3, num: 3, den: 4 }));
check(
  "boog naar een nieuwe toonsoort houdt de spelling",
  buildScore([n("a", 68, 8, 2)], bars34, (q) => K(q >= 9 ? "G" : "C"), "treble", set)[0].bars.map((b) =>
    b.flatMap((e) => e.heads.map((h) => `${h.id}@${h.step}${h.acc ?? ""}${e.cont ? "~" : ""}`)),
  ),
  [[], [], ["a@3b"], ["a@3~"]],
);
check("forcedAcc: verbergen haalt ook een verplicht teken weg", forcedAcc(1, "#", false, "hide"), { acc: null, caut: false });
check("forcedAcc: show haalt de haakjes weg", forcedAcc(0, "n", true, "show"), { acc: "n", caut: false });
check("forcedAcc: zonder keuze blijft het", forcedAcc(-1, "b", false, undefined), { acc: "b", caut: false });

if (failures) {
  console.log(`\nwaarschuwingsvoortekens: ${failures} FOUT`);
  process.exit(1);
}
console.log("waarschuwingsvoortekens: alles klopt");
