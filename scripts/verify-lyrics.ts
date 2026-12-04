// Controles voor liedtekst in de notatie (src/lib/notation/lyrics.ts, stap 7 van docs/notatie.md). Draait in
// `pnpm verify:theory`. Elke verwachting met de hand uitgeschreven.

import { assignLyrics, cleanLyric, lyricText, syllabicOf, syllables } from "../src/lib/notation/lyrics";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

check("woorden en lettergrepen", syllables("Hap-py birth-day to you"), ["Hap-", "py", "birth-", "day", "to", "you"]);
check("drie lettergrepen", syllables("ev-ery-bo-dy"), ["ev-", "ery-", "bo-", "dy"]);
check("melisme met _", syllables("Glo _ _ ri-a"), ["Glo", null, null, "ri-", "a"]);
check("kopjes, haken en lege regels tellen niet", syllables("# Verse 1\n[Chorus]\n\nla la\n  li"), ["la", "la", "li"]);
check("leestekens blijven staan", syllables("Oh, yeah!"), ["Oh,", "yeah!"]);
check("dubbel streepje is één", syllables("a--b"), ["a-", "b"]);

check("plaats in het woord", [
  syllabicOf(undefined, "to"),
  syllabicOf(undefined, "Hap-"),
  syllabicOf("Hap-", "py"),
  syllabicOf("ev-", "ery-"),
  syllabicOf("py", "birth-"),
], ["single", "begin", "end", "middle", "begin"]);
check("tekst zonder streepje", ["Hap-", "py", "-"].map(lyricText), ["Hap", "py", ""]);

check(
  "verdelen over de noten, null wist",
  [...assignLyrics(["a", "b", "c", "d"], ["Hap-", null, "py"]).entries()],
  [["a", "Hap-"], ["b", null], ["c", "py"]],
);
check("meer lettergrepen dan noten: de rest valt weg", [...assignLyrics(["a"], ["la", "li"]).entries()], [["a", "la"]]);

check("intypen schoonmaken", ["Hap-", " py ", "la--", "", "-", "a b"].map(cleanLyric), ["Hap-", "py", "la-", null, null, "ab"]);

if (failures) {
  console.log(`\nliedtekst: ${failures} FOUT`);
  process.exit(1);
}
console.log("liedtekst: alles klopt");
