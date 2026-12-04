// Controles voor Guitar Pro (src/lib/notation/gp.ts, stap 4 van docs/notatie.md). Draait in `pnpm verify:theory`.
// Schrijven gaat via ons MusicXML en alphaTab naar GP7; lezen terug via alphaTab. Elke verwachting met de hand
// uitgeschreven (standaardstemming E2 A2 D3 G3 B3 E4 = 40 45 50 55 59 64, snaar 1 is de hoogste).

import { readGuitarPro, writeGuitarPro } from "../src/lib/notation/gp";
import { writeMusicXml, type XmlIn, type XmlNote, type XmlPartIn } from "../src/lib/notation/musicxml";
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

const C: Key = { tonic: "C", mode: "major" };
const bars = (n: number, num = 4, den = 4) => Array.from({ length: n }, (_, i) => ({ start: (i * num * 4) / den, len: (num * 4) / den, num, den }));
const nt = (id: string, pitch: number, start: number, length: number): XmlNote => ({ id, pitch, start, length });
const gp = (parts: XmlPartIn[], opts: Partial<XmlIn> = {}) =>
  writeGuitarPro(writeMusicXml({ title: "Test", bars: bars(2), keyAt: () => C, tempos: [{ q: 0, bpm: 120 }], parts, ...opts }));
const brief = (ns: XmlNote[]) => ns.map((n) => [n.pitch, n.start, n.length, n.tab ? `${n.tab.s}/${n.tab.f}` : null]);

// 1. Gitaar: E2 open, C4 op de B-snaar fret 1, dan G3 en B3 samen als open snaren; een .gp is een zip (PK).
const bytes = gp([{ id: "g", name: "Guitar", notes: [nt("a", 40, 0, 1), nt("b", 60, 1, 1), nt("c", 55, 2, 2), nt("d", 59, 2, 2)], score: { tab: "with" } }]);
check("GP7 is een zip", [bytes[0], bytes[1]], [0x50, 0x4b]);
let read = readGuitarPro(bytes);
check("één spoor met zijn naam", read.parts.map((p) => p.name), ["Guitar"]);
check("noten en tab terug", brief(read.parts[0].notes), [[40, 0, 1, "6/0"], [60, 1, 1, "2/1"], [55, 2, 2, "3/0"], [59, 2, 2, "2/0"]]);
check("gitaarbalk met tab en standaardstemming", read.parts[0].score, { staff: "guitar", tab: "with", tuning: "standard" });
check("tempo, maatsoort, toonsoort", [read.bpm, read.meters, read.keys], [120, [{ bar: 0, num: 4, den: 4 }], [{ bar: 0, key: { tonic: "C", mode: "major" } }]]);

// 2. Een noot over de maatstreep (tel 3, twee tellen) komt terug als één noot.
read = readGuitarPro(gp([{ id: "g", name: "Guitar", notes: [nt("a", 60, 3, 2)], score: { tab: "with" } }]));
check("boog wordt één noot", brief(read.parts[0].notes), [[60, 3, 2, "2/1"]]);

// 3. Triolen op de eerste tel.
read = readGuitarPro(gp([{ id: "g", name: "Guitar", notes: [nt("a", 64, 0, 1 / 3), nt("b", 65, 1 / 3, 1 / 3), nt("c", 67, 2 / 3, 1 / 3)], score: { tab: "with" } }]));
// E4 open op snaar 1, F4 fret 1, G4 fret 3.
check("triolen", brief(read.parts[0].notes), [[64, 0, 0.333333, "1/0"], [65, 0.333333, 0.333333, "1/1"], [67, 0.666667, 0.333333, "1/3"]]);

// 4. Basgitaar met vier snaren: E1 open en C2 op de A-snaar fret 3.
read = readGuitarPro(gp([{ id: "b", name: "Bass", notes: [nt("a", 28, 0, 2), nt("b", 36, 2, 2)], score: { tab: "with", tuning: "bass4" } }]));
check("bas: noten en tab", brief(read.parts[0].notes), [[28, 0, 2, "4/0"], [36, 2, 2, "3/3"]]);
check("bas: balk en stemming", read.parts[0].score, { staff: "bassGuitar", tab: "with", tuning: "bass4" });

// 5. Capo 2: D4 is de B-snaar fret 1 vanaf de capo; de capo komt mee terug.
read = readGuitarPro(gp([{ id: "g", name: "Guitar", notes: [nt("a", 62, 0, 4)], score: { tab: "with", capo: 2 } }]));
check("capo 2", [brief(read.parts[0].notes), read.parts[0].score.capo], [[[62, 0, 4, "2/1"]], 2]);

// 6. G majeur in 3/4, tempo 90.
read = readGuitarPro(gp([{ id: "g", name: "Guitar", notes: [nt("a", 67, 0, 3)], score: { tab: "with" } }], { bars: bars(1, 3, 4), keyAt: () => ({ tonic: "G", mode: "major" }), tempos: [{ q: 0, bpm: 90 }] }));
check("G majeur, 3/4, 90", [read.bpm, read.meters, read.keys], [90, [{ bar: 0, num: 3, den: 4 }], [{ bar: 0, key: { tonic: "G", mode: "major" } }]]);
check("G4 op de hoge E fret 3", brief(read.parts[0].notes), [[67, 0, 3, "1/3"]]);

// 7. Piano zonder tab (twee balken) naast een gitaar: beide sporen, de piano zonder tab.
read = readGuitarPro(
  gp([
    { id: "p", name: "Piano", notes: [nt("a", 72, 0, 4), nt("b", 48, 0, 4)], score: { staff: "grand" } },
    { id: "g", name: "Guitar", notes: [nt("c", 52, 0, 4)], score: { tab: "with" } },
  ]),
);
check("twee sporen", read.parts.map((p) => p.name), ["Piano", "Guitar"]);
check("piano: beide handen, geen tab", [brief(read.parts[0].notes), read.parts[0].score], [[[48, 0, 4, null], [72, 0, 4, null]], { staff: "grand" }]);
// E3 = 52: de D-snaar fret 2.
check("gitaar ernaast", brief(read.parts[1].notes), [[52, 0, 4, "4/2"]]);

// 8. Gitaar met een doorklinkende bas (vanzelf twee stemmen): de lage E2 (snaar 6 open) komt terug als stem 2,
// de B3's (snaar 2 open) als stem 1.
read = readGuitarPro(gp([{ id: "g", name: "Guitar", notes: [nt("e", 40, 0, 4), nt("a", 59, 0, 1), nt("b", 59, 1, 1), nt("c", 59, 2, 1), nt("d", 59, 3, 1)], score: { tab: "with", voices: true } }]));
check(
  "twee stemmen terug",
  read.parts[0].notes.map((n) => [n.pitch, n.start, n.length, n.tab ? `${n.tab.s}/${n.tab.f}` : null, n.voice ?? 1]),
  [[40, 0, 4, "6/0", 2], [59, 0, 1, "2/0", 1], [59, 1, 1, "2/0", 1], [59, 2, 1, "2/0", 1], [59, 3, 1, "2/0", 1]],
);

// 9. Dynamiek heen en terug: p (49) op de eerste twee noten, f (96) op de laatste twee.
read = readGuitarPro(gp([{ id: "g", name: "Guitar", notes: [nt("a", 60, 0, 1), nt("b", 62, 1, 1), nt("c", 64, 2, 1), nt("d", 65, 3, 1)].map((n, i) => ({ ...n, vel: i < 2 ? 49 : 96 })), score: { tab: "with" } }]));
check("dynamiek terug", read.parts[0].notes.map((n) => n.vel), [49, 49, 96, 96]);
read = readGuitarPro(gp([{ id: "k", name: "Keys", notes: [nt("a", 60, 0, 1), nt("b", 62, 1, 1), nt("c", 64, 2, 1), nt("d", 65, 3, 1)].map((n, i) => ({ ...n, vel: i < 2 ? 49 : 96 })) }]));
check("dynamiek terug zonder tab", read.parts[0].notes.map((n) => n.vel), [49, 49, 96, 96]);

// 10. Liedtekst heen en terug: "Hap-py birth-day", in een akkoord op de bovenste noot.
read = readGuitarPro(gp([{ id: "v", name: "Voice", notes: [nt("a", 67, 0, 1), nt("b", 67, 1, 1), nt("c", 69, 2, 1), nt("c2", 60, 2, 1), nt("d", 67, 3, 1)].map((n) => ({ ...n, ...({ a: { lyric: "Hap-" }, b: { lyric: "py" }, c: { lyric: "birth-" }, d: { lyric: "day" } } as Record<string, { lyric: string }>)[n.id] })) }]));
check("liedtekst terug", read.parts[0].notes.map((n) => [n.pitch, n.lyric ?? null]), [[67, "Hap-"], [67, "py"], [60, null], [69, "birth-"], [67, "day"]]);
// Twee coupletten: Guitar Pro heeft een regel per couplet; "la" "li" en "lo" "lu" op twee noten.
read = readGuitarPro(gp([{ id: "v", name: "Voice", notes: [{ ...nt("a", 67, 0, 1), lyric: "la", verses: ["lo"] }, { ...nt("b", 69, 1, 1), lyric: "li", verses: ["lu"] }] }]));
check("twee coupletten terug", read.parts[0].notes.map((n) => [n.lyric ?? null, n.verses ?? null]), [["la", ["lo"]], ["li", ["lu"]]]);

// 10b. Flam, ghost note en roll op de snare (zoals in verify-musicxml.ts): tel 1 gewoon, tel 2 met een voorslag een 64ste
// ervoor, tel 3 een ghost note, tel 4 acht 32sten. Guitar Pro kent ze als voorslag, ghost note en tremolo; de plekken
// komen exact terug (een voorslag kort de tel ervoor niet in), de ghost note heeft aanslag 30 en de voorslag ruim de helft
// van zijn slag.
{
  const v = (id: string, start: number, length: number, vel: number) => ({ ...nt(id, 38, start, length), vel });
  read = readGuitarPro(gp([{ id: "d", name: "Drums", score: { staff: "drums" }, notes: [v("a", 0, 1, 90), v("g", 0.9375, 0.0625, 50), v("b", 1, 1, 100), v("c", 2, 1, 30), ...Array.from({ length: 8 }, (_, k) => v(`r${k}`, 3 + k * 0.125, 0.125, 90))] }]));
  const ns = [...read.parts[0].notes].sort((x, y) => x.start - y.start);
  check("drums: plekken van flam, ghost en roll terug", ns.map((n) => [n.start, n.length]), [[0, 1], [0.9375, 0.0625], [1, 1], [2, 1], ...Array.from({ length: 8 }, (_, k) => [3 + k * 0.125, 0.125])]);
  check("drums: ghost note zacht, voorslag de helft", [ns[3].vel, ns[1].vel === Math.round(ns[2].vel! * 0.55)], [30, true]);
}

// 11. Drums heen en terug: hihat op elke tel (de laatste open), snare op 2 en 4, bassdrum een halve, in maat 2 een hele
// crash. Een percussiebalk; de voeten in stem 2.
read = readGuitarPro(
  gp([{ id: "d", name: "Drums", score: { staff: "drums" }, notes: [nt("k", 36, 0, 2), nt("h0", 42, 0, 1), nt("h1", 42, 1, 1), nt("h2", 42, 2, 1), nt("h3", 46, 3, 1), nt("s1", 38, 1, 1), nt("s3", 38, 3, 1), nt("c", 49, 4, 4)] }]),
);
check("drums terug", [read.parts[0].score, read.parts[0].notes.map((n) => [n.pitch, n.start, n.length, n.voice ?? 1])], [
  { staff: "drums" },
  [[36, 0, 2, 2], [42, 0, 1, 1], [38, 1, 1, 1], [42, 1, 1, 1], [42, 2, 1, 1], [38, 3, 1, 1], [46, 3, 1, 1], [49, 4, 4, 1]],
]);

// 12. Schuine strepen heen en terug: C4 en E4 op tel 1 en D4 op tel 2 als strepen, F4 gewoon.
read = readGuitarPro(gp([{ id: "g", name: "Guitar", notes: [{ ...nt("a", 60, 0, 1), slash: true }, { ...nt("b", 64, 0, 1), slash: true }, { ...nt("c", 62, 1, 1), slash: true }, nt("d", 65, 2, 2)] }]));
check("strepen terug", read.parts[0].notes.map((n) => [n.pitch, n.start, n.slash ?? false]), [[60, 0, true], [64, 0, true], [62, 1, true], [65, 2, false]]);

if (failures) {
  console.log(`\ngp: ${failures} FOUT`);
  process.exit(1);
}
console.log("gp: alles klopt");
