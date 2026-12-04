// Controles voor clip aliases (src/lib/clipAlias.ts). Draait in `pnpm verify:theory`. De verwachte waarden zijn met
// de hand uitgeschreven.

import { aliasCount, makeAlias, makeUnique, syncAliases } from "../src/lib/clipAlias";
import { stretchClip, type MidiClip, type Note } from "../src/lib/midi";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const N = (id: string, pitch: number, start: number): Note => ({ id, pitch, start, length: 1, vel: 100 });
const clip = (id: string, start: number, notes: Note[], extra: Partial<MidiClip> = {}): MidiClip => ({ id, start, bars: 1, notes, ...extra });
type Song = { midiClips: Record<string, MidiClip[]> };
/** Een bewerking zoals update() hem doet: kopie, aanpassen, dan syncAliases. */
const edit = (s: Song, fn: (d: Song) => void): Song => {
  const next = structuredClone(s);
  fn(next);
  syncAliases(s, next);
  return next;
};
const pitches = (s: Song, t: string) => s.midiClips[t].map((c) => c.notes.map((n) => n.pitch));

// ---------------------------------------------------------------- maken
const a = clip("a", 0, [N("n1", 60, 0)]);
const { original, alias } = makeAlias(a, "b");
check("makeAlias: zelfde koppeling, achter het origineel, nieuwe id", [original.link === alias.link, !!original.link, alias.start, alias.id, alias.fresh], [true, true, 1, "b", true]);
check("makeAlias: een tweede alias houdt de koppeling", makeAlias(original, "c").alias.link, original.link);
let s: Song = { midiClips: { t: [a] } };
s = edit(s, (d) => { d.midiClips.t = [original, alias]; });
check("na de bewerking: twee gekoppeld, fresh weg", [s.midiClips.t.map((c) => !!c.link), s.midiClips.t.some((c) => "fresh" in c), aliasCount(s, original.link)], [[true, true], false, 2]);

// ---------------------------------------------------------------- doorgeven
s = edit(s, (d) => { d.midiClips.t[1].notes.push(N("n2", 64, 1)); });
check("een noot erbij in de alias komt ook in het origineel", pitches(s, "t"), [[60, 64], [60, 64]]);
s = edit(s, (d) => { d.midiClips.t[0].cc = { cc1: [{ at: 0, v: 10 }] }; });
check("controllers gaan mee", s.midiClips.t[1].cc, { cc1: [{ at: 0, v: 10 }] });
s = edit(s, (d) => { delete d.midiClips.t[1].cc; });
check("controllers weghalen gaat ook mee", "cc" in s.midiClips.t[0], false);
s = edit(s, (d) => { d.midiClips.t[1].start = 3; d.midiClips.t[1].bars = 2; });
check("plek en lengte blijven per blok", s.midiClips.t.map((c) => [c.start, c.bars]), [[0, 1], [3, 2]]);
// Een alias op een ander spoor.
s = edit(s, (d) => { d.midiClips.u = [{ ...makeAlias(d.midiClips.t[0], "x", 8).alias }]; });
s = edit(s, (d) => { d.midiClips.u[0].notes[0].pitch = 48; });
check("over sporen heen", [pitches(s, "t"), pitches(s, "u")], [[[48, 64], [48, 64]], [[48, 64]]]);
check("drie gekoppeld", aliasCount(s, s.midiClips.t[0].link), 3);
// De bewerkte kopie blijft los van de andere objecten (geen gedeelde lijst).
check("geen gedeelde lijsten", s.midiClips.t[0].notes !== s.midiClips.t[1].notes, true);

// ---------------------------------------------------------------- los
s = edit(s, (d) => { d.midiClips.u[0] = makeUnique(d.midiClips.u[0]); });
s = edit(s, (d) => { d.midiClips.u[0].notes[0].pitch = 50; });
check("los gemaakt: eigen inhoud, de rest blijft", [pitches(s, "t"), pitches(s, "u"), aliasCount(s, s.midiClips.t[0].link)], [[[48, 64], [48, 64]], [[50, 64]], 2]);
// Een gewone kopie van een alias (zonder fresh) wordt los.
s = edit(s, (d) => { d.midiClips.t.push({ ...structuredClone(d.midiClips.t[0]), id: "copy", start: 5 }); });
check("gewone kopie wordt los", [s.midiClips.t.map((c) => !!c.link)], [[true, true, false]]);
// Een alias weggooien: de laatste overgebleven verliest zijn koppeling.
s = edit(s, (d) => { d.midiClips.t = d.midiClips.t.filter((c) => c.id !== "b"); });
check("alleen over: geen koppeling meer", s.midiClips.t.map((c) => !!c.link), [false, false]);
// Zonder koppelingen verandert er niets.
const plain: Song = { midiClips: { t: [clip("p", 0, [N("q", 60, 0)])] } };
check("zonder koppeling niets", JSON.stringify(edit(plain, (d) => { d.midiClips.t[0].notes[0].pitch = 61; })), JSON.stringify({ midiClips: { t: [clip("p", 0, [N("q", 61, 0)])] } }));

// Uitrekken (MidiClip.tsx met de toets van "stretch"): de inhoud in het venster rekt mee vanaf het begin van het venster.
const sc = stretchClip({ id: "s", start: 0, bars: 1, offset: 0.25, notes: [N("a", 60, 0), N("b", 62, 2)], cc: { cc1: [{ at: 2, v: 5 }] } as MidiClip["cc"] }, 2);
check("uitrekken: noten vanaf het venster (tel 1) twee keer zo ver en lang", sc.notes.map((n) => [n.start, n.length]), [[0, 1], [3, 2]]);
check("uitrekken: controllers mee", sc.cc, { cc1: [{ at: 3, v: 5 }] });
check("uitrekken met 1: hetzelfde blok", stretchClip(sc, 1) === sc, true);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt.`);
  process.exit(1);
}
console.log("clip aliases: alle controles kloppen.");
