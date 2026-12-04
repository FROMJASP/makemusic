// Controles voor de notatie (src/lib/notation/, stap 2 van docs/notatie.md). Draait in `pnpm verify:theory`.
// Alle verwachte waarden zijn met de hand uitgeschreven, vóór de code: wie het naspeelt, moet lezen wat klinkt.

import { spellPitch, spellLine, spellChord, spelledName, accidentalsInBar, type Spelled } from "../src/lib/notation/spell";
import type { Key } from "../src/lib/theory";
import { staffStep, stepLetter, pitchAtStep, clefsFor, keySigSteps, stemDown, ledgers, clipBars } from "../src/lib/notation/layout";
import { TimeMap } from "../src/lib/tempoMap";
import { buildScore, moveDiatonic, splitVoices, type ScoreNoteIn } from "../src/lib/notation/score";
import { barEvents, type ScoreBar, type ScoreSettings, type ScoreNote, type BarEvent } from "../src/lib/notation/rhythm";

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
const one = (p: number, key: Key, o?: { next?: number; spell?: number }) => spelledName(spellPitch(p, key, o));
const line = (ps: number[], key: Key) => spellLine(ps, key).map(spelledName);

// ---------------------------------------------------------------- laddertonen

check("C majeur, laddertonen", [60, 62, 64, 65, 67, 69, 71, 72].map((p) => one(p, K("C"))), ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"]);
check("F# majeur: E# en geen F", [66, 68, 70, 71, 73, 75, 77].map((p) => one(p, K("F#"))), ["F#4", "G#4", "A#4", "B4", "C#5", "D#5", "E#5"]);
check("C# majeur: B# hoort bij het octaaf eronder", [60, 61, 65].map((p) => one(p, K("C#"))), ["B#3", "C#4", "E#4"]);
check("Gb majeur: Cb hoort bij het octaaf erboven", [59, 66, 65, 63].map((p) => one(p, K("Gb"))), ["Cb4", "Gb4", "F4", "Eb4"]);
check("Eb mineur: Cb, Gb, Db", [59, 66, 61, 63].map((p) => one(p, K("Eb", "minor"))), ["Cb4", "Gb4", "Db4", "Eb4"]);
check("lage en hoge octaven", [21, 24, 108, 127].map((p) => one(p, K("C"))), ["A0", "C1", "C8", "G9"]);

// ---------------------------------------------------------------- andere tonen zonder richting

// Majeur zonder context: #1, b3, #4, b6, b7 (C C# D Eb E F F# G Ab A Bb B).
check("C majeur, losse chromatische tonen", [61, 63, 66, 68, 70].map((p) => one(p, K("C"))), ["C#4", "Eb4", "F#4", "Ab4", "Bb4"]);
check("G majeur, losse chromatische tonen", [68, 70, 61, 63, 65].map((p) => one(p, K("G"))), ["G#4", "Bb4", "C#4", "Eb4", "F4"]);
check("Bb majeur, losse chromatische tonen", [71, 61, 64, 66, 68].map((p) => one(p, K("Bb"))), ["B4", "Db4", "E4", "Gb4", "Ab4"]);
// Mineur: b2, #3, #4, verhoogde 6 en 7.
check("A mineur: verhoogde 6 en 7 als kruis", [66, 68].map((p) => one(p, K("A", "minor"))), ["F#4", "G#4"]);
check("A mineur: b2, #3, #4", [70, 61, 63].map((p) => one(p, K("A", "minor"))), ["Bb4", "C#4", "D#4"]);
check("C mineur: verhoogde 6 en 7 zijn A en B", [69, 71].map((p) => one(p, K("C", "minor"))), ["A4", "B4"]);
check("C mineur: b2, #3, #4", [61, 64, 66].map((p) => one(p, K("C", "minor"))), ["Db4", "E4", "F#4"]);
check("Eb mineur: verhoogde 6 en 7 zijn C en D", [60, 62].map((p) => one(p, K("Eb", "minor"))), ["C4", "D4"]);
check("F# mineur: verhoogde 7 is E#", [65, 63].map((p) => one(p, K("F#", "minor"))), ["E#4", "D#4"]);
check("G# mineur: verhoogde 7 is F##", one(67, K("G#", "minor")), "F##4");

// ---------------------------------------------------------------- richting

check("C majeur, chromatisch omhoog", line([60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72], K("C")), ["C4", "C#4", "D4", "D#4", "E4", "F4", "F#4", "G4", "G#4", "A4", "A#4", "B4", "C5"]);
check("C majeur, chromatisch omlaag", line([72, 71, 70, 69, 68, 67, 66, 65, 64, 63, 62, 61, 60], K("C")), ["C5", "B4", "Bb4", "A4", "Ab4", "G4", "Gb4", "F4", "E4", "Eb4", "D4", "Db4", "C4"]);
check("Eb majeur, chromatisch omhoog", line([63, 64, 65, 66, 67], K("Eb")), ["Eb4", "E4", "F4", "F#4", "G4"]);
// Cb, Fb, E# en B# als losse toon alleen in toonsoorten met vijf of meer voortekens; anders de gewone naam.
check("Eb majeur, chromatisch omlaag: E, geen Fb", line([67, 66, 65, 64, 63], K("Eb")), ["G4", "Gb4", "F4", "E4", "Eb4"]);
check("Gb majeur: b7 is Fb", one(64, K("Gb")), "Fb4");
check("C majeur, omhoog naar C: B, geen B#", line([71, 72], K("C")), ["B4", "C5"]);
// Een dubbel voorteken alleen als het niet anders kan: in Gb majeur is G de naam, nooit Abb.
check("Gb majeur: G omlaag blijft G", line([68, 67, 66], K("Gb")), ["Ab4", "G4", "Gb4"]);
check("F# majeur: E omhoog blijft E", line([63, 64, 65], K("F#")), ["D#4", "E4", "E#4"]);
check("A mineur: G# blijft G# ook dalend", line([69, 68, 67], K("A", "minor")), ["A4", "G#4", "G4"]);
check("losse noot met volgende hoger", one(61, K("C"), { next: 62 }), "C#4");
check("losse noot met volgende lager", one(61, K("C"), { next: 60 }), "Db4");
check("herhaalde noot volgt de noot erna", line([61, 61, 60], K("C")), ["Db4", "Db4", "C4"]);

// ---------------------------------------------------------------- zelf kiezen

// `spell` is de letter: 0 C, 1 D, 2 E, 3 F, 4 G, 5 A, 6 B.
check("spell G: F# wordt Gb", one(66, K("C"), { spell: 4 }), "Gb4");
check("spell F: Gb wordt F#", one(66, K("Bb"), { spell: 3 }), "F#4");
check("spell B: C wordt B#", one(60, K("C"), { spell: 6 }), "B#3");
check("spell D: C wordt Dbb", one(60, K("C"), { spell: 1 }), "Dbb4");
check("spell C: B wordt Cb in het octaaf erboven", one(71, K("C"), { spell: 0 }), "Cb5");
check("spell G blijft Gb, ook als de richting de standaard verandert", [one(78, K("C"), { spell: 4 }), one(78, K("C"), { spell: 4, next: 80 })], ["Gb5", "Gb5"]);
check("spell telt niet bij meer dan twee voortekens", one(60, K("C"), { spell: 2 }), "C4");

// ---------------------------------------------------------------- akkoorden

check("akkoord zonder dubbele letter: F en F# wordt F en Gb", spellChord([65, 66], K("C")).map(spelledName), ["F4", "Gb4"]);
check("D7 in G majeur", spellChord([62, 66, 69, 72], K("G")).map(spelledName), ["D4", "F#4", "A4", "C5"]);
check("E-akkoord in A mineur", spellChord([64, 68, 71], K("A", "minor")).map(spelledName), ["E4", "G#4", "B4"]);

// ---------------------------------------------------------------- voortekens in een maat

const sp = (s: string): Spelled => {
  const m = /^([A-G])(#{0,2}|b{0,2})(-?\d)$/.exec(s)!;
  return { letter: "CDEFGAB".indexOf(m[1]), alter: m[2].startsWith("#") ? m[2].length : -m[2].length, octave: Number(m[3]) };
};
const acc = (names: string[], key: Key) => accidentalsInBar(names.map(sp), key);
check("C majeur: F# F# F", acc(["F#4", "F#4", "F4"], K("C")), ["#", null, "n"]);
check("G majeur: F# F F#", acc(["F#4", "F4", "F#4"], K("G")), [null, "n", "#"]);
check("G majeur: F in twee octaven, elk een herstellingsteken", acc(["F4", "F5"], K("G")), ["n", "n"]);
check("C majeur: voorteken geldt alleen in dat octaaf", acc(["C#4", "C#5", "C#4"], K("C")), ["#", "#", null]);
check("Bb majeur: Bb B Bb", acc(["Bb4", "B4", "Bb4"], K("Bb")), [null, "n", "b"]);
check("C# majeur: B# geen teken", acc(["B#3", "E#4"], K("C#")), [null, null]);
check("C majeur: Dbb en daarna Db", acc(["Dbb4", "Db4"], K("C")), ["bb", "b"]);
check("D majeur: C## en C#", acc(["C##4", "C#4"], K("D")), ["##", "#"]);

// ---------------------------------------------------------------- ritme (weergave-kwantiseren, noten en rusten)

// Een gebeurtenis als tekst: n of r, begin in kwartnoten in de maat, + de geschreven waarde, ~ voor een boog,
// t voor een triool, b<n> voor de waardestreep-groep.
const fmt = (e: BarEvent) => `${e.ids.length ? "n" : "r"}${+e.at.toFixed(3)}+${e.dur}${e.tie ? "~" : ""}${e.tuplet !== undefined ? "t" : ""}${e.beam !== undefined ? "b" + e.beam : ""}`;
const bars44 = (n: number): ScoreBar[] => Array.from({ length: n }, (_, i) => ({ start: i * 4, len: 4, num: 4, den: 4 }));
const sn = (start: number, length: number, pitch = 60, id = `${start}`): ScoreNote => ({ id, pitch, start, length });
const S16: ScoreSettings = { q: 0.25, tuplets: false, clean: false, noOverlap: true };
const R = (notes: ScoreNote[], bars: ScoreBar[] = bars44(1), set: ScoreSettings = S16) => barEvents(notes, bars, set).map((b) => b.map(fmt).join(" "));

check("hele noot", R([sn(0, 4)]), ["n0+4"]);
check("halve met punt en een kwartrust", R([sn(0, 3)]), ["n0+3 r3+1"]);
check("halve op tel 2 wordt twee kwarten met een boog", R([sn(1, 2)]), ["r0+1 n1+1~ n2+1 r3+1"]);
check("kwart met punt en een achtste", R([sn(0, 1.5), sn(1.5, 0.5)]), ["n0+1.5 n1.5+0.5 r2+2"]);
check("achtste na de tel, dan over de tel met een boog", R([sn(0.5, 1.5)]), ["r0+0.5 n0.5+0.5~ n1+1 r2+2"]);
check("lege maat is een hele rust", R([]), ["r0+4"]);
check("zestienden en een achtste onder één waardestreep", R([sn(0, 0.25), sn(0.25, 0.25), sn(0.5, 0.5)]), ["n0+0.25b0 n0.25+0.25b0 n0.5+0.5b0 r1+1 r2+2"]);
check("over de maatstreep met een boog", R([sn(3, 2)], bars44(2)), ["r0+2 r2+1 n3+1~", "n0+1 r1+1 r2+2"]);
check("weergave-kwantiseren: iets te vroeg en te laat", R([sn(0.03, 0.95), sn(0.98, 1)]), ["n0+1 n1+1 r2+2"]);
check("triool achtsten", R([sn(0, 1 / 3), sn(1 / 3, 1 / 3), sn(2 / 3, 1 / 3)], bars44(1), { ...S16, tuplets: true }), ["n0+0.5tb0 n0.333+0.5tb0 n0.667+0.5tb0 r1+1 r2+2"]);
check("zonder triolen blijven ze op het raster", R([sn(0, 1 / 3, 60, "a"), sn(1 / 3, 1 / 3, 62, "b"), sn(2 / 3, 1 / 3, 64, "c")]), ["n0+0.25b0 n0.25+0.5b0 n0.75+0.25b0 r1+1 r2+2"]);
check("6/8: kwart met punt, achtste, kwart", R([sn(0, 1.5), sn(1.5, 0.5), sn(2, 1)], [{ start: 0, len: 3, num: 6, den: 8 }]), ["n0+1.5 n1.5+0.5 n2+1"]);
check("6/8: lege maat is een hele rust", R([], [{ start: 0, len: 3, num: 6, den: 8 }]), ["r0+3"]);
check("3/4: kwart en halve", R([sn(0, 1), sn(1, 2)], [{ start: 0, len: 3, num: 3, den: 4 }]), ["n0+1 n1+2"]);
check("geen overlap: de eerste stopt waar de tweede begint", R([sn(0, 2, 60, "a"), sn(1, 1, 64, "b")]), ["n0+1 n1+1 r2+2"]);
check("zonder clean: korte noot met rust erachter", R([sn(0, 0.8), sn(1, 1)]), ["n0+0.75 r0.75+0.25 n1+1 r2+2"]);
check("clean: het gaatje wordt dicht", R([sn(0, 0.8), sn(1, 1)], bars44(1), { ...S16, clean: true }), ["n0+1 n1+1 r2+2"]);
check("akkoord: één gebeurtenis met drie noten", barEvents([sn(0, 1, 60, "a"), sn(0, 1, 64, "b"), sn(0.02, 1, 67, "c")], bars44(1), S16)[0][0].ids, ["a", "b", "c"]);

// ---------------------------------------------------------------- de balk

const st = (name: string, clef: Parameters<typeof staffStep>[1]) => staffStep(sp(name), clef);
check("G-sleutel: E4 onderste lijn, F5 bovenste, C4 eerste hulplijn", ["E4", "F4", "G4", "B4", "F5", "A5", "C4"].map((n) => st(n, "treble")), [0, 1, 2, 4, 8, 10, -2]);
check("F-sleutel: G2 onderste lijn, D3 middelste, A3 bovenste, C4 hulplijn", ["G2", "D3", "A3", "C4"].map((n) => st(n, "bass")), [0, 4, 8, 10]);
check("gitaar: lage E (E2) onder drie hulplijnen, hoge E (E4) in de bovenste ruimte", ["E2", "E4"].map((n) => st(n, "treble8vb")), [-7, 7]);
check("basgitaar: lage E (E1) op de eerste hulplijn", st("E1", "bass8vb"), -2);
check("terug van de balk: stap 0 op de G-sleutel is E4", stepLetter(0, "treble"), { letter: 2, octave: 4 });
check("terug van de balk: gitaar stap -7 is E2", stepLetter(-7, "treble8vb"), { letter: 2, octave: 2 });
check("toonhoogte op de balk: F-lijn in G majeur is F#", pitchAtStep(8, "treble", K("G")), 78);
check("toonhoogte op de balk: B in F majeur is Bb", pitchAtStep(4, "treble", K("F")), 70);
check("toonhoogte op de balk met eigen herstellingsteken", pitchAtStep(8, "treble", K("G"), 0), 77);
check("sleutel vanzelf: laag een F-sleutel", clefsFor("auto", [40, 43, 47]), ["bass"]);
check("sleutel vanzelf: hoog een G-sleutel", clefsFor("auto", [60, 64, 67]), ["treble"]);
check("piano: twee balken", clefsFor("grand", []), ["treble", "bass"]);
check("voortekening D majeur op de G-sleutel: F en C", keySigSteps(K("D"), "treble"), { steps: [8, 5], sharps: true });
check("voortekening E majeur: F C G D", keySigSteps(K("E"), "treble").steps, [8, 5, 9, 6]);
check("voortekening F majeur: B", keySigSteps(K("F"), "treble"), { steps: [4], sharps: false });
check("voortekening Eb majeur op de F-sleutel: B E A", keySigSteps(K("Eb"), "bass").steps, [2, 5, 1]);
check("voortekening C mineur gelijk aan Eb majeur", keySigSteps(K("C", "minor"), "treble").steps, [4, 7, 3]);
check("geen voortekening in A mineur", keySigSteps(K("A", "minor"), "treble").steps, []);
check("stok: onder de middelste lijn omhoog, erop omlaag", [stemDown([2]), stemDown([4]), stemDown([0, 9])], [false, true, true]);
check("hulplijnen: C4 een, A3 twee, C6 twee", [ledgers(-2), ledgers(-4), ledgers(12)], [[-2], [-2, -4], [10, 12]]);
check("maten van een blok in 4/4", clipBars({ start: 2, bars: 2 }, new TimeMap({ bpm: 120 })), [{ bar: 2, start: 0, len: 4, num: 4, den: 4 }, { bar: 3, start: 4, len: 4, num: 4, den: 4 }]);
check(
  "maten van een blok met een maatsoortwissel naar 3/4 op maat 3",
  clipBars({ start: 2, bars: 2 }, new TimeMap({ bpm: 120, meters: [{ bar: 3, num: 3, den: 4 }] })),
  [{ bar: 2, start: 0, len: 4, num: 4, den: 4 }, { bar: 3, start: 4, len: 3, num: 3, den: 4 }],
);
check("maten van een blok met offset: de inhoud begint een maat eerder", clipBars({ start: 0, bars: 1, offset: 1 }, new TimeMap({ bpm: 120 })), [{ bar: 0, start: 4, len: 4, num: 4, den: 4 }]);

// ---------------------------------------------------------------- van blok naar balk

const heads = (st: ReturnType<typeof buildScore>[number]) => st.bars.flat().flatMap((e) => e.heads.map((h) => `${spelledName(h.spelled)}@${h.step}${h.acc ?? ""}`));
{
  const notes = [sn(0, 1, 60, "a"), sn(1, 1, 61, "b"), sn(2, 1, 62, "c"), sn(3, 1, 61, "d")];
  const st = buildScore(notes, bars44(1), () => K("C"), "auto", S16);
  check("C C# D C# in C majeur: kruis een keer per maat", heads(st[0]), ["C4@-2", "C#4@-2#", "D4@-1", "C#4@-2"]);
}
{
  const st = buildScore([sn(0, 4, 72, "h"), sn(0, 4, 48, "l")], bars44(1), () => K("C"), "grand", S16);
  check("piano: C5 boven, C3 onder", [heads(st[0]), heads(st[1]), st.map((x) => x.clef)], [["C5@5"], ["C3@3"], ["treble", "bass"]]);
}
{
  const st = buildScore([sn(0, 1, 64, "a"), sn(0, 1, 65, "b"), sn(0, 1, 67, "c")], bars44(1), () => K("C"), "treble", S16);
  const e = st[0].bars[0][0];
  check("akkoord E F G: stok omhoog, F naast de stok", [e.down, e.heads.map((h) => h.side)], [false, [false, true, false]]);
}
{
  const st = buildScore([sn(3, 2, 66, "a")], bars44(2), () => K("C"), "treble", S16);
  check("F# over de maatstreep: het vervolg zonder kruis", heads(st[0]), ["F#4@1#", "F#4@1"]);
}

// ---------------------------------------------------------------- twee stemmen

{
  const v = (ns: ScoreNoteIn[], auto = true) => {
    const m = splitVoices(ns, auto);
    return ns.map((n) => m.get(n.id));
  };
  // Gitaar met een doorklinkende bas: E3 heel, G4 B4 G4 B4 erboven; B4 begint terwijl E3 klinkt, dus de bas is stem 2.
  const gtr = [sn(0, 4, 52, "bas"), sn(0, 1, 67, "a"), sn(1, 1, 71, "b"), sn(2, 1, 67, "c"), sn(3, 1, 71, "d")];
  check("gitaar met bas: de bas wordt stem 2", v(gtr), [2, 1, 1, 1, 1]);
  // Liggende bovenstem C5, daaronder E4 F4 G4: de binnenstem is stem 2.
  check("liggende bovenstem", v([sn(0, 4, 72, "top"), sn(1, 1, 64, "a"), sn(2, 1, 65, "b"), sn(3, 1, 67, "c")]), [1, 2, 2, 2]);
  // Een akkoord (zelfde begin) blijft samen in stem 1.
  check("akkoord blijft één stem", v([sn(0, 4, 60, "a"), sn(0, 4, 64, "b"), sn(0, 4, 67, "c")]), [1, 1, 1]);
  // Een eigen keuze geldt: de bas met stem 1 blijft stem 1; zonder vanzelf scheiden telt alleen stem 2 van een noot.
  check("eigen keuze stem 1 blijft", v([{ ...sn(0, 4, 52, "bas"), voice: 1 }, sn(1, 1, 71, "b")]), [1, 1]);
  check("zonder vanzelf: alleen eigen stem 2", v([sn(0, 4, 52, "bas"), { ...sn(1, 1, 71, "b"), voice: 2 }], false), [1, 2]);

  type St = ReturnType<typeof buildScore>[number];
  const brief = (st: St, bi: number) =>
    st.bars[bi].map((e) => `${e.at}:${e.dur}:v${e.voice ?? "-"}:${e.down ? "d" : "u"}:${e.heads.length ? e.heads.map((h) => spelledName(h.spelled)).join("+") : "r"}`);
  // E5 en D5 als halven boven een hele C4: stem 1 omhoog, stem 2 omlaag, op tijd gesorteerd.
  let st = buildScore([sn(0, 2, 76, "e"), sn(2, 2, 74, "d"), sn(0, 4, 60, "c")], bars44(1), () => K("C"), "treble", S16, { voices: true });
  check("twee stemmen in een maat", brief(st[0], 0), ["0:2:v1:u:E5", "0:4:v2:d:C4", "2:2:v1:u:D5"]);
  // Maat 1 alleen C5 (gewone stok, omlaag), maat 2 alleen een eigen stem-2-noot A3: stem 1 krijgt daar een hele rust.
  st = buildScore([sn(0, 4, 72, "c"), { ...sn(4, 2, 57, "a"), voice: 2 }], bars44(2), () => K("C"), "treble", S16);
  check("maat zonder stem 2 blijft gewoon", brief(st[0], 0), ["0:4:v-:d:C5"]);
  check("maat met alleen stem 2: rust voor stem 1", brief(st[0], 1), ["0:4:v1:u:r", "0:2:v2:d:A3", "2:2:v2:d:r"]);
  // Secunde F4 G4 in stem 2: stok omlaag, dus de onderste kop (F4) naast de stok; los zou G4 naast de stok staan.
  st = buildScore([sn(0, 4, 84, "top"), { ...sn(0, 4, 65, "f"), voice: 2 }, { ...sn(0, 4, 67, "g"), voice: 2 }], bars44(1), () => K("C"), "treble", S16);
  const low = st[0].bars[0].find((e) => e.voice === 2)!;
  check("secunde in stem 2: F4 naast de stok", low.heads.map((h) => `${spelledName(h.spelled)}:${h.side}`), ["F4:true", "G4:false"]);
}

check("over de balk: E4 een stap omhoog in C is F4", moveDiatonic(64, 1, K("C")), 65);
check("over de balk: F#4 een stap omhoog in G is G4", moveDiatonic(66, 1, K("G")), 67);
check("over de balk: Bb4 een stap omhoog in F is C5", moveDiatonic(70, 1, K("F")), 72);
check("over de balk: C4 een stap omlaag in C is B3", moveDiatonic(60, -1, K("C")), 59);
check("over de balk: E4 omhoog in D majeur is F#4", moveDiatonic(64, 1, K("D")), 66);
check("over de balk: een octaaf is zeven stappen", moveDiatonic(61, 7, K("C")), 72 + 1);

if (failures) {
  console.log(`\nnotatie: ${failures} FOUT`);
  process.exit(1);
}
console.log("notatie: alles klopt");
