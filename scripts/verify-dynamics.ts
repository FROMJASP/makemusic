// Controles voor dynamiek en articulaties in de notatie (src/lib/notation/dynamics.ts, stap 7 van docs/notatie.md).
// Draait in `pnpm verify:theory`. Elke verwachting met de hand uitgeschreven: banden pp < 41, p < 57, mp < 72,
// mf < 88, f < 104, daarboven ff.

import { artMark, artTexts, dynamicsOf, dynOf, DYN_VEL } from "../src/lib/notation/dynamics";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

check("banden", [20, 40, 41, 56, 57, 71, 72, 87, 88, 103, 104, 127].map(dynOf), ["pp", "pp", "p", "p", "mp", "mp", "mf", "mf", "f", "f", "ff", "ff"]);
check("elk teken valt in zijn eigen band", Object.entries(DYN_VEL).map(([d, v]) => dynOf(v) === d), [true, true, true, true, true, true]);

const on = (vels: number[]) => vels.map((vel, q) => ({ q, vel }));
check("alles even hard: geen tekens", dynamicsOf(on([90, 90, 90, 90])), { marks: [], hairpins: [] });
check("p en dan f", dynamicsOf(on([49, 49, 96, 96])), { marks: [{ q: 0, dyn: "p" }, { q: 2, dyn: "f" }], hairpins: [] });
// 90 valt in f, maar de aanslag erna is weer mf: geen nieuw teken.
check("één toevallig hardere noot", dynamicsOf(on([80, 90, 80, 80])), { marks: [{ q: 0, dyn: "mf" }], hairpins: [] });
// De laatste noot hoeft niet te blijven.
check("wissel op de laatste noot", dynamicsOf(on([49, 49, 96])), { marks: [{ q: 0, dyn: "p" }, { q: 2, dyn: "f" }], hairpins: [] });
// 49 60 72 84 96: elke stap harder, samen 47: crescendo van 0 tot 4, p aan het begin, f aan het eind.
check("crescendo", dynamicsOf(on([49, 60, 72, 84, 96])), { marks: [{ q: 0, dyn: "p" }, { q: 4, dyn: "f" }], hairpins: [{ from: 0, to: 4, kind: "cresc" }] });
// 96 96 80 64 49 49: f, dan zachter van 1 tot 4, p aan het eind.
check("decrescendo", dynamicsOf(on([96, 96, 80, 64, 49, 49])), { marks: [{ q: 0, dyn: "f" }, { q: 4, dyn: "p" }], hairpins: [{ from: 1, to: 4, kind: "dim" }] });
// Twee stappen omhoog is te kort voor een crescendo; 80 84 88 is samen maar 8.
check("te kort of te weinig: geen haarspeld", dynamicsOf(on([80, 84, 88, 88])).hairpins, []);

check("namen van articulaties", ["Staccato", "Spiccato", "Short", "Staccatissimo", "Accent", "Marcato", "Tenuto", "Tremolo", "Pizzicato", "Legato", "Sustain", "Long"].map(artMark), [
  "staccato", "staccato", "staccato", "staccatissimo", "accent", "marcato", "tenuto", "tremolo", "pizz", null, null, null,
]);
check(
  "pizz. en arco bij wisselen",
  artTexts([{ q: 0, mark: null }, { q: 1, mark: "pizz" }, { q: 2, mark: "pizz" }, { q: 3, mark: "staccato" }, { q: 4, mark: "pizz" }]),
  [{ q: 1, text: "pizz." }, { q: 3, text: "arco" }, { q: 4, text: "pizz." }],
);

if (failures) {
  console.log(`\ndynamiek: ${failures} FOUT`);
  process.exit(1);
}
console.log("dynamiek: alles klopt");
