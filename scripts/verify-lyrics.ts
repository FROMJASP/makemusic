// Controles voor liedtekst in de notatie (src/lib/notation/lyrics.ts, stap 7 van docs/notatie.md). Draait in
// `pnpm verify:theory`. Elke verwachting met de hand uitgeschreven.

import { assignLyrics, cleanLyric, extenders, lyricText, setVerse, syllabicOf, syllables, verseCount, verseOf, versesFrom } from "../src/lib/notation/lyrics";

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
// Een "_" na een woord: dat woord houdt aan (verlengstreep), de noot zelf krijgt niets.
check("melisme met _", syllables("Glo _ _ ri-a"), ["Glo_", null, null, "ri-", "a"]);
// Midden in een woord loopt het streepje al door: geen verlengstreep. Vooraan is er niets om aan te houden.
check("melisme in een woord", syllables("Glo- _ ri-a"), ["Glo-", null, "ri-", "a"]);
check("melisme vooraan", syllables("_ la"), [null, "la"]);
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

// Verlengstrepen: van de lettergreep op "_" tot het laatste begin zonder lettergreep erna.
// "love_" op 0, niets op 1 en 2, "me" op 3: van 0 tot 2. "you_" aan het eind met nog één noot: 4 tot 5.
check("verlengstrepen", extenders(["love_", undefined, null, "me", "you_", undefined]), [{ from: 0, to: 2 }, { from: 4, to: 5 }]);
// Direct gevolgd door een lettergreep, of als laatste: geen streep.
check("geen verlengstreep zonder melisme", extenders(["a_", "b", "c_"]), []);
check("tekst zonder verlengstreep", lyricText("love_"), "love");
check("verlengstreep typen", ["love__", "_", "Hap-_", "la_ "].map(cleanLyric), ["love_", null, "Hap-", "la_"]);

// Coupletten: 1 is lyric, 2 en verder in verses.
const n0 = { id: "a", lyric: "one" };
const n2 = setVerse(n0, 3, "three");
check("couplet 3 zetten", n2, { id: "a", lyric: "one", verses: [null, "three"] });
check("coupletten lezen", [1, 2, 3, 4].map((v) => verseOf(n2, v)), ["one", undefined, "three", undefined]);
check("couplet 3 wissen ruimt op", setVerse(n2, 3, null), { id: "a", lyric: "one" });
check("couplet 1 wissen", setVerse(n0, 1, null), { id: "a" });
check("aantal coupletten", [verseCount([n0]), verseCount([n0, n2]), verseCount([{}]), verseCount([{ verses: ["x"] }])], [1, 3, 0, 2]);
// Kopjes Verse/Couplet beginnen een nieuw couplet, Chorus niet; het eerste kopje maakt geen leeg couplet.
check("coupletten uit een tekst", versesFrom("# Verse 1\nla la\n# Chorus\nli\n# Verse 2\nlo lo lo"), [["la", "la", "li"], ["lo", "lo", "lo"]]);
check("tekst zonder kopjes is één couplet", versesFrom("a b"), [["a", "b"]]);

if (failures) {
  console.log(`\nliedtekst: ${failures} FOUT`);
  process.exit(1);
}
console.log("liedtekst: alles klopt");
