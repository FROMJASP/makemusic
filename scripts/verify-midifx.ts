// Controles voor de MIDI-effecten (src/lib/midiFx.ts, stap 6b van docs/pianoroll.md). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { bakeMidiFx, chance01, liveFxSpec, newMidiFx, param, playedClips, runMidiFx, type MidiFx, type MidiFxType } from "../src/lib/midiFx";
import { audibleNotes, notesInSeconds, type MidiClip, type Note } from "../src/lib/midi";
import { inKey } from "../src/lib/keySnap";
import { TimeMap } from "../src/lib/tempoMap";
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
const N = (id: string, pitch: number, start: number, length: number, vel = 100): Note => ({ id, pitch, start, length, vel });
const C: Key = { tonic: "C", mode: "major" };
const inC = () => C;
const fx = (type: MidiFxType, p: Record<string, number> = {}, id = type): MidiFx => ({ ...newMidiFx(type, id), p: { ...newMidiFx(type, id).p, ...p } });
const run = (notes: Note[], ...chain: MidiFx[]) => runMidiFx(notes, chain, inC);
const brief = (l: Note[]) => l.map((n) => [n.pitch, n.start, n.length]);
const pv = (l: Note[]) => l.map((n) => [n.pitch, n.start, n.vel]);
const cmaj = (len = 1) => [N("c", 60, 0, len), N("e", 64, 0, len), N("g", 67, 0, len)];

// ---------------------------------------------------------------- parameters
check("standaard en grenzen", [param(fx("arp"), "rate"), param(fx("arp", { octaves: 9 }), "octaves"), param(fx("arp", { gate: Number.NaN }), "gate")], [3, 4, 80]);

// ---------------------------------------------------------------- arpeggiator
check("arp: 1/16 op, gate 80%", brief(run(cmaj(), fx("arp"))), [[60, 0, 0.2], [64, 0.25, 0.2], [67, 0.5, 0.2], [60, 0.75, 0.2]]);
check("arp: twee octaven in achtsten", brief(run([N("c", 60, 0, 2), N("e", 64, 0, 2)], fx("arp", { rate: 1, octaves: 2, gate: 100 }))), [[60, 0, 0.5], [64, 0.5, 0.5], [72, 1, 0.5], [76, 1.5, 0.5]]);
check("arp: neer", run(cmaj(0.75), fx("arp", { pattern: 1 })).map((n) => n.pitch), [67, 64, 60]);
const gap = [...cmaj(0.5), N("c2", 60, 1, 0.5), N("e2", 64, 1, 0.5), N("g2", 67, 1, 0.5)];
check("arp: na een stilte weer vooraan", pv(run(gap, fx("arp"))).map((x) => [x[0], x[1]]), [[60, 0], [64, 0.25], [60, 1], [64, 1.25]]);
check("arp: een noot naast het raster klinkt vanaf de volgende tik", run([N("c", 60, 0.1, 1)], fx("arp")).map((n) => n.start), [0.25, 0.5, 0.75, 1]);
check("arp: aanslag van de toon", run([N("c", 60, 0, 0.5, 30), N("e", 64, 0, 0.5, 90)], fx("arp")).map((n) => n.vel), [30, 90]);
const r1 = run(cmaj(2), fx("arp", { pattern: 3 }));
check("arp willekeurig: elke keer hetzelfde, alleen tonen uit het akkoord", [JSON.stringify(r1) === JSON.stringify(run(cmaj(2), fx("arp", { pattern: 3 }))), r1.length, r1.every((n) => [60, 64, 67].includes(n.pitch))], [true, 8, true]);

// ---------------------------------------------------------------- akkoord
check("akkoord majeur op C", run([N("c", 60, 0, 1)], fx("chord", { shape: 2 })).map((n) => n.pitch), [60, 64, 67]);
check("akkoord uit de toonsoort op D: D F A", run([N("d", 62, 0, 1)], fx("chord", { shape: 0 })).map((n) => n.pitch), [62, 65, 69]);
check("akkoord septiem uit de toonsoort op G3", run([N("g", 55, 0, 1)], fx("chord", { shape: 1 })).map((n) => n.pitch), [55, 59, 62, 65]);
check("octaaf niet boven 127", run([N("h", 120, 0, 1)], fx("chord", { shape: 5 })).map((n) => n.pitch), [120]);
check("dubbele toon één keer", run([N("c", 60, 0, 1), N("e", 64, 0, 1)], fx("chord", { shape: 2 })).map((n) => n.pitch), [60, 64, 67, 68, 71]);

// ---------------------------------------------------------------- toonladder
check("toonladder omlaag: C# wordt C, F# wordt F", run([N("a", 61, 0, 1), N("b", 66, 1, 1)], fx("scale")).map((n) => n.pitch), [60, 65]);
check("toonladder omhoog: C# wordt D", run([N("a", 61, 0, 1)], fx("scale", { dir: 1 })).map((n) => n.pitch), [62]);
check("twee noten op dezelfde toon: één", run([N("a", 61, 0, 1), N("b", 60, 0, 1, 50)], fx("scale")).map((n) => [n.pitch, n.vel]), [[60, 100]]);

// ---------------------------------------------------------------- velocity
check("velocity: helft plus 10", run([N("a", 60, 0, 1, 100)], fx("velocity", { scale: 50, offset: 10 })).map((n) => n.vel), [60]);
check("velocity nooit onder 1", run([N("a", 60, 0, 1, 2)], fx("velocity", { scale: 0 })).map((n) => n.vel), [1]);
check("velocity nooit boven 127", run([N("a", 60, 0, 1, 120)], fx("velocity", { scale: 200 })).map((n) => n.vel), [127]);
const vr = run([N("a", 60, 0, 1, 64), N("b", 62, 1, 1, 64), N("c", 64, 2, 1, 64)], fx("velocity", { random: 20 })).map((n) => n.vel);
check("velocity toeval: binnen 20 en elke keer hetzelfde", [vr.every((v) => v >= 44 && v <= 84), JSON.stringify(vr) === JSON.stringify(run([N("a", 60, 0, 1, 64), N("b", 62, 1, 1, 64), N("c", 64, 2, 1, 64)], fx("velocity", { random: 20 })).map((n) => n.vel))], [true, true]);

// ---------------------------------------------------------------- echo
check("echo: drie keer een achtste later, 60% zachter", pv(run([N("a", 60, 0, 0.25, 100)], fx("echo"))), [[60, 0, 100], [60, 0.5, 60], [60, 1, 36], [60, 1.5, 22]]);
check("echo met een octaaf omhoog stopt boven 127", run([N("a", 100, 0, 0.25)], fx("echo", { pitch: 12 })).map((n) => n.pitch), [100, 112, 124]);

// ---------------------------------------------------------------- randomizer
const line = Array.from({ length: 16 }, (_, i) => N(`n${i}`, 60 + (i % 5), i * 0.5, 0.5));
check("randomizer kans 0: niets verandert", brief(run(line, fx("random", { chance: 0 }))), brief(line));
const rr = run(line, fx("random", { chance: 100, range: 2, inKey: 0 }));
check("randomizer: binnen twee halve tonen", rr.every((n, i) => Math.abs(n.pitch - line[i].pitch) <= 2), true);
check("randomizer op de toonsoort", run(line, fx("random", { chance: 100, range: 5 })).every((n) => inKey(n.pitch, C)), true);
check("toeval uit een tekst ligt tussen 0 en 1", [chance01("a"), chance01("b")].every((x) => x >= 0 && x < 1) && chance01("a") !== chance01("b"), true);

// ---------------------------------------------------------------- keten
check("uitgezet doet niets", brief(run(cmaj(), { ...fx("arp"), off: true })), brief(cmaj()));
check("akkoord dan arp", run([N("c", 60, 0, 1)], fx("chord", { shape: 2 }), fx("arp", { rate: 1 })).map((n) => [n.pitch, n.start]), [[60, 0], [64, 0.5]]);
check("arp dan akkoord", run([N("c", 60, 0, 1)], fx("arp", { rate: 1 }), fx("chord", { shape: 2 })).map((n) => [n.pitch, n.start]), [[60, 0], [64, 0], [67, 0], [60, 0.5], [64, 0.5], [67, 0.5]]);

// ---------------------------------------------------------------- blokken
const map = new TimeMap({ bpm: 120 });
const song = {
  key: C,
  sections: [{ key: null, bars: [{}] }, { key: { tonic: "D", mode: "major" } as Key, bars: [{}] }],
  midiClips: {} as Record<string, MidiClip[]>,
};
const clip: MidiClip = { id: "m", start: 0, bars: 2, notes: [N("a", 61, 1, 1), N("b", 61, 5, 1)] };
song.midiClips.t = [clip];
check("zonder keten de blokken zelf", playedClips(song, { id: "t" }, map) === song.midiClips.t, true);
check("toonsoort per deel: C# in C wordt C, in D blijft hij", playedClips(song, { id: "t", midiFx: [fx("scale")] }, map)![0].notes.map((n) => n.pitch), [60, 61]);
const off: MidiClip = { id: "o", start: 1, bars: 1, offset: 0.25, notes: [N("x", 61, 0.5, 0.25), N("y", 61, 1.5, 0.25)], cc: { cc1: [{ at: 0.5, v: 10 }, { at: 2, v: 20 }] } as MidiClip["cc"] };
song.midiClips.u = [off];
const po = playedClips(song, { id: "u", midiFx: [fx("velocity", { offset: -50 })] }, map)![0];
check("venster verwerkt: geen offset, noot voor het venster weg", [po.offset, brief(po.notes), po.notes[0].vel], [undefined, [[61, 0.5, 0.25]], 50]);
check("controllers schuiven mee", po.cc, { cc1: [{ at: 1, v: 20 }] });
let k = 0;
const baked = bakeMidiFx(song, { id: "t", midiFx: [fx("chord", { shape: 2 })] }, map, () => `z${++k}`);
check("vastzetten: dezelfde noten met nieuwe id's", [baked[0].notes.map((n) => [n.id, n.pitch]), baked[0].id], [[["z1", 61], ["z2", 65], ["z3", 68], ["z4", 61], ["z5", 65], ["z6", 68]], "m"]);

// Echostaart: een echo na het eind van het blok klinkt uit (tail), en vastzetten maakt het blok langer.
const tailSong = { ...song, midiClips: { e: [{ id: "e", start: 0, bars: 1, notes: [N("a", 60, 3, 1)] }] as MidiClip[] } };
const ec = playedClips(tailSong, { id: "e", midiFx: [fx("echo", { time: 1, repeats: 3, decay: 60 })] }, map)![0];
// Noot op tel 3 (1 tel), echo's op 3,5 4 4,5: de laatste loopt tot 5,5, het blok is 4 tellen.
check("echostaart: tail tot het eind van de laatste echo", ec.tail, 1.5);
check("echostaart: de echo's klinken", audibleNotes(ec, map).map((n) => [n.start, n.vel]), [[3, 100], [3.5, 60], [4, 36], [4.5, 22]]);
check("echostaart in seconden (de motor)", notesInSeconds([ec], map).length, 4);
check("zonder staart geen tail", playedClips(tailSong, { id: "e", midiFx: [fx("velocity")] }, map)![0].tail, undefined);
const eb = bakeMidiFx(tailSong, { id: "e", midiFx: [fx("echo", { time: 1, repeats: 3, decay: 60 })] }, map, () => "q")[0];
check("vastzetten: geen tail, blok tot de maat waarin de staart ophoudt", [eb.tail, eb.bars, audibleNotes(eb, map).length], [undefined, 2, 4]);

// Live: de keten voor de motor (engine/src/midifx.rs leest dezelfde volgorde van getallen).
const live = liveFxSpec([fx("arp", { rate: 3, gate: 50 }), fx("echo", { time: 1, decay: 60 }), { ...fx("chord"), off: true }, fx("scale", { dir: 1 })], { tonic: "D", mode: "major" }, 96);
check("live: alleen werkzame effecten, getallen omgerekend", live?.stages, [
  { kind: "arp", p: [0.25, 0, 1, 0.5] },
  { kind: "echo", p: [0.5, 3, 0.6, 0] },
  { kind: "scale", p: [1] },
]);
// D majeur: D E F# G A B C# = 2 4 6 7 9 11 1.
check("live: toonsoort als bits", live?.scale, (1 << 2) | (1 << 4) | (1 << 6) | (1 << 7) | (1 << 9) | (1 << 11) | (1 << 1));
check("live: zonder werkzame effecten null", liveFxSpec([{ ...fx("velocity"), off: true }], { tonic: "C", mode: "major" }, 120), null);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (midiFx)`);
  process.exit(1);
}
console.log("midiFx: alle controles kloppen");
