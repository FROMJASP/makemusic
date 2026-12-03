// Controles voor noten bewerken in de piano roll (src/lib/noteEdit.ts). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import {
  chopNotes, copyNotes, duplicateNotes, fixedLength, invertNotes, joinNotes, legatoNotes, lengthBy,
  moveStartBy, notesOfPitch, pasteNotes, removeOverlaps, reverseNotes, setVelocity, splitNotesAt,
  stretchNotes, toggleMute,
} from "../src/lib/noteEdit";
import { audibleNotes, type Note } from "../src/lib/midi";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const ids = (...x: string[]) => new Set(x);
const N = (id: string, pitch: number, start: number, length: number, vel = 100): Note => ({ id, pitch, start, length, vel });
let k = 0;
const fresh = () => `x${++k}`;
/** Alleen wat telt, zonder id: toonhoogte, begin, lengte. */
const brief = (l: Note[]) => l.map((n) => [n.pitch, n.start, n.length]);

// Een maat C E G als kwartnoten, daarna een C van een halve maat.
const base = [N("a", 60, 0, 1), N("b", 64, 1, 1), N("c", 67, 2, 1), N("d", 60, 3, 2)];

check("toets C4 kiest beide C's", notesOfPitch(base, 60), ["a", "d"]);

// ------------------------------------------------------------ kopiëren en plakken
const clip = copyNotes(base, ids("b", "c"))!;
check("klembord begint bij 0", clip, { span: 2, notes: [{ pitch: 64, start: 0, length: 1, vel: 100 }, { pitch: 67, start: 1, length: 1, vel: 100 }] });
check("niets gekozen: geen klembord", copyNotes(base, ids()), null);
k = 0;
const pasted = pasteNotes(base, clip, 8, fresh);
check("plakken op tel 8", brief(pasted.notes), [[60, 0, 1], [64, 1, 1], [67, 2, 1], [60, 3, 2], [64, 8, 1], [67, 9, 1]]);
check("plakken geeft de nieuwe id's", pasted.ids, ["x1", "x2"]);

// ------------------------------------------------------------ dupliceren
k = 0;
// a en b: van 0 tot 2, op een raster van 1/4 tel blijft dat 2 tellen.
check("dupliceren direct erachter", brief(duplicateNotes(base, ids("a", "b"), 0.25, fresh).notes), [[60, 0, 1], [64, 1, 1], [60, 2, 1], [67, 2, 1], [60, 3, 2], [64, 3, 1]]);
// Een noot van 0,4 tel op een raster van 1 tel: één hele tel verder.
k = 0;
check("dupliceren rondt af op het raster", brief(duplicateNotes([N("e", 62, 0.5, 0.4)], ids("e"), 1, fresh).notes), [[62, 0.5, 0.4], [62, 1.5, 0.4]]);
k = 0;
check("tweede keer dupliceren gaat verder", brief(duplicateNotes(duplicateNotes([N("e", 62, 0, 1)], ids("e"), 1, fresh).notes, ids("x1"), 1, fresh).notes), [[62, 0, 1], [62, 1, 1], [62, 2, 1]]);

// ------------------------------------------------------------ knippen en hakken
k = 0;
check("knippen op tel 4 in de lange C", brief(splitNotesAt(base, ids("d"), 4, fresh)), [[60, 0, 1], [64, 1, 1], [67, 2, 1], [60, 3, 1], [60, 4, 1]]);
check("knippen buiten de noot doet niets", brief(splitNotesAt(base, ids("a"), 1, fresh)), brief(base));
k = 0;
check("hakken in kwarten", brief(chopNotes([N("f", 60, 0.5, 1.5)], ids("f"), 0.5, fresh)), [[60, 0.5, 0.5], [60, 1, 0.5], [60, 1.5, 0.5]]);
k = 0;
check("hakken op een raster dat niet op het begin valt", brief(chopNotes([N("f", 60, 0.25, 1)], ids("f"), 0.5, fresh)), [[60, 0.25, 0.25], [60, 0.5, 0.5], [60, 1, 0.25]]);

// ------------------------------------------------------------ samenvoegen
const parts = [N("p", 60, 0, 1, 90), N("q", 60, 1, 1, 40), N("r", 60, 3, 1), N("s", 64, 1, 1)];
check("samenvoegen: raken wordt één, gat blijft", brief(joinNotes(parts, ids("p", "q", "r", "s"))), [[60, 0, 2], [64, 1, 1], [60, 3, 1]]);
check("samenvoegen houdt de aanslag van de eerste", joinNotes(parts, ids("p", "q"))[0].vel, 90);

// ------------------------------------------------------------ legato, vaste lengte, overlap
const stacc = [N("a", 60, 0, 0.25), N("b", 64, 0, 0.25), N("c", 67, 1.5, 0.25), N("d", 72, 3, 0.25)];
check("legato tot de volgende aanslag, laatste blijft", brief(legatoNotes(stacc, ids("a", "b", "c", "d"))), [[60, 0, 1.5], [64, 0, 1.5], [67, 1.5, 1.5], [72, 3, 0.25]]);
check("vaste lengte", brief(fixedLength(stacc, ids("a", "c"), 0.5)), [[60, 0, 0.5], [64, 0, 0.25], [67, 1.5, 0.5], [72, 3, 0.25]]);
const over = [N("a", 60, 0, 3), N("b", 60, 2, 1), N("c", 64, 1, 4)];
check("overlap weg: alleen dezelfde toonhoogte", brief(removeOverlaps(over, ids("a", "b", "c"))), [[60, 0, 2], [60, 2, 1], [64, 1, 4]]);

// ------------------------------------------------------------ dempen
const muted = toggleMute(base, ids("a", "b"));
check("dempen zet mute", muted.map((n) => !!n.mute), [true, true, false, false]);
check("nog eens: weer aan, veld weg", toggleMute(muted, ids("a", "b")).map((n) => "mute" in n), [false, false, false, false]);
check("gemengd wordt eerst helemaal gedempt", toggleMute(muted, ids("a", "c")).map((n) => !!n.mute), [true, true, true, false]);
check("gedempt klinkt niet", audibleNotes({ id: "m", start: 0, bars: 2, notes: muted }).map((n) => n.id), ["c", "d"]);

// ------------------------------------------------------------ uitrekken, omkeren, spiegelen
check("twee keer zo lang vanaf het begin van de selectie", brief(stretchNotes(base, ids("b", "c"), 2)), [[60, 0, 1], [64, 1, 2], [67, 3, 2], [60, 3, 2]]);
check("half zo lang", brief(stretchNotes(base, ids("a", "b", "c"), 0.5)), [[60, 0, 0.5], [64, 0.5, 0.5], [67, 1, 0.5], [60, 3, 2]]);
// Selectie a b c: van 0 tot 3. a (0-1) wordt 2-3, c (2-3) wordt 0-1.
check("omkeren", brief(reverseNotes(base, ids("a", "b", "c"))), [[67, 0, 1], [64, 1, 1], [60, 2, 1], [60, 3, 2]]);
// Laagste 60, hoogste 67: 60 wordt 67, 64 wordt 63.
check("spiegelen om het midden", brief(invertNotes(base, ids("a", "b", "c"))), [[67, 0, 1], [63, 1, 1], [60, 2, 1], [60, 3, 2]]);

// ------------------------------------------------------------ lengte, aanslag, linkerrand
check("langer met een kwart", brief(lengthBy(base, ids("a"), 0.25, 0.125)).slice(0, 1), [[60, 0, 1.25]]);
check("korter stopt op het minimum", brief(lengthBy(base, ids("a"), -5, 0.125)).slice(0, 1), [[60, 0, 0.125]]);
check("aanslag begrensd", setVelocity(base, ids("a", "b"), 200).map((n) => n.vel), [127, 127, 100, 100]);
check("linkerrand naar rechts, eind blijft", brief(moveStartBy(base, ids("d"), 0.5, 0.125)).slice(3), [[60, 3.5, 1.5]]);
check("linkerrand niet voor tel 0", brief(moveStartBy(base, ids("a"), -2, 0.125)).slice(0, 1), [[60, 0, 1]]);
check("linkerrand niet voorbij het eind", brief(moveStartBy(base, ids("a"), 5, 0.125)).slice(0, 1), [[60, 0.875, 0.125]]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (noten bewerken)`);
  process.exit(1);
}
console.log("noten bewerken: alles klopt");
