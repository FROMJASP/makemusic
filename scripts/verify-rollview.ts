// Controles voor "zien" in de piano roll (stap 2 van docs/pianoroll.md). Draait in `pnpm verify:theory`.
// Verwachte waarden met de hand uitgeschreven: akkoorden uit de theorie, niet uit de code overgetypt.

import { chordOfPitches, drumRowNames, fitZoom, ghostNotes, gridStep, noteColor, rowsFor } from "../src/lib/rollView";
import type { MidiClip, Note } from "../src/lib/midi";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const N = (pitch: number, start = 0, length = 1, extra: Partial<Note> = {}): Note => ({ id: `n${pitch}-${start}`, pitch, start, length, vel: 100, ...extra });
const C = { tonic: "C", mode: "major" as const };
const F = { tonic: "F", mode: "major" as const };

// ------------------------------------------------------------ raster
check("1/8 triool is een derde tel", gridStep(0.5, "t"), 1 / 3);
check("1/4 gepunteerd is anderhalve tel", gridStep(1, "d"), 1.5);
check("1/64 is een zestiende tel", gridStep(0.0625), 0.0625);

// ------------------------------------------------------------ rijen
check("zonder vouwen 128 rijen, bovenaan 127", [rowsFor(undefined, [], C).length, rowsFor(undefined, [], C)[0]], [128, 127]);
check("vouwen op noten: hoog naar laag, dubbel eruit", rowsFor("notes", [N(60), N(64), N(60, 2), N(36)], C), [64, 60, 36]);
check("vouwen op noten: wat je sleept blijft", rowsFor("notes", [N(60)], C, [62]), [62, 60]);
check("vouwen zonder noten: middelste C", rowsFor("notes", [], C), [60]);
// C groot: 7 van de 12; van 0 tot 127 zijn er 10 volle octaven (70) plus 120..127 = C D E F G (5): 75.
check("vouwen op C groot: 75 rijen", rowsFor("scale", [], C).length, 75);
check("vouwen op C groot: bovenaan G9 (127), dan F (125)", rowsFor("scale", [], C).slice(0, 2), [127, 125]);
// F groot heeft Bb (pitch class 10) en geen B (11).
check("F groot: Bb erin, B niet", [rowsFor("scale", [], F).includes(70), rowsFor("scale", [], F).includes(71)], [true, false]);

// ------------------------------------------------------------ akkoorden
check("C E G is C", chordOfPitches([60, 64, 67], C), "C");
check("A C E is Am", chordOfPitches([57, 60, 64], C), "Am");
check("E G C (eerste omkering) is C/E", chordOfPitches([64, 67, 72], C), "C/E");
check("G B D F is G7", chordOfPitches([55, 59, 62, 65], C), "G7");
check("D F A C is Dm7", chordOfPitches([50, 53, 57, 60], C), "Dm7");
check("B D F is Bdim", chordOfPitches([59, 62, 65], C), "Bdim");
// A C E G: Am7 met A onderin; met C onderin dezelfde tonen als C6.
check("A C E G met A onderin is Am7", chordOfPitches([57, 60, 64, 67], C), "Am7");
check("C E G A met C onderin is C6", chordOfPitches([48, 64, 67, 69], C), "C6");
check("Bb D F in F groot gespeld met mol", chordOfPitches([58, 62, 65], F), "Bb");
check("twee keer dezelfde toon: geen akkoord", chordOfPitches([60, 72], C), null);
check("C en G is een kwint (C5)", chordOfPitches([48, 55], C), "C5");
check("cluster C C# D: onbekend", chordOfPitches([60, 61, 62], C), null);

// ------------------------------------------------------------ spoken
// Dit blok op maat 2 zonder offset; het andere op maat 3 met offset een maat (inhoud vanaf tel 4).
// Noot van het andere op tel 5 (lengte 1) klinkt op maat 3 + 1/4: hier tel (3 - 2) * 4 + 1 = 5.
const here: MidiClip = { id: "a", start: 2, bars: 4, notes: [] };
const other: MidiClip = { id: "b", start: 3, bars: 1, offset: 1, notes: [N(62, 5), N(64, 0), N(65, 7.5, 2), N(67, 6, 1, { mute: true })] };
check("spoken: verschoven, alleen wat klinkt, ingekort op het eind", ghostNotes(here, [{ clip: other, color: "red" }, { clip: here, color: "x" }]).map((g) => [g.pitch, g.start, g.length]), [[62, 5, 1], [65, 7.5, 0.5]]);

// ------------------------------------------------------------ drumnamen
check("drumnamen: eigen noot en GM", [...drumRowNames([{ id: "k", sound: "kick" }, { id: "s", sound: "snare", note: 40 }], { kick: "Kick", snare: "Snare" })], [[36, "Kick"], [40, "Snare"]]);

// ------------------------------------------------------------ kleur en zoom
check("kleur per spoor", noteColor("track", N(60), "#123456"), "#123456");
check("kleur per aanslag: zacht blauw, hard rood", [noteColor("vel", N(60, 0, 1, { vel: 1 }), ""), noteColor("vel", N(60, 0, 1, { vel: 127 }), "")], ["hsl(220 70% 55%)", "hsl(0 70% 55%)"]);
check("kleur per toonhoogte: elk octaaf dezelfde", noteColor("pitch", N(60), "") === noteColor("pitch", N(72), ""), true);
// 8 tellen in 900 px: 900 * 0,9 / 8 = 101,25 px per tel. 10 rijen in 400 px: floor(400 * 0,85 / 10) = 34, maximaal 30.
check("zoom naar selectie", fitZoom(8, 10, 900, 400), { ppb: 101.25, row: 30 });

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (piano roll: zien)`);
  process.exit(1);
}
console.log("piano roll zien (rijen, raster, akkoorden, spoken, drumnamen): alles klopt");
