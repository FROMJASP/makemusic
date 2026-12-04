// Controles voor timing in de piano roll (stap 4 van docs/pianoroll.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import { quantize, type Note } from "../src/lib/midi";
import { drumGrooveHits, type DrumKit } from "../src/lib/drums";
import { timeMap } from "../src/lib/tempoMap";
import { applyGroove, cleanQuantize, grooveFrom, humanizeNotes, nearestSlot, quantizeNotes, slotAt } from "../src/lib/midiTiming";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const N = (id: string, start: number, length = 0.5, vel = 100): Note => ({ id, pitch: 60, start, length, vel });
const pos = (l: Note[]) => l.map((n) => [r6(n.start), r6(n.length)]);

// Raster van een achtste (0,5 tel).
const notes = [N("a", 0.1, 0.3), N("b", 0.62, 0.5), N("c", 1.2, 0.9)];
// Hard: begin naar 0, 0,5, 1; eind 0,4 -> 0,5 (0 + een stap), 1,12 -> 1 (0,5 + 0,5), 2,1 -> 2.
check("hard kwantiseren zoals het oude Q", pos(quantizeNotes(notes, 0.5)), pos(quantize(notes, 0.5)));
check("hard kwantiseren", pos(quantizeNotes(notes, 0.5)), [[0, 0.5], [0.5, 0.5], [1, 1]]);
// Alleen het begin: de lengtes blijven.
check("alleen het begin", pos(quantizeNotes(notes, 0.5, { ends: "start" })), [[0, 0.3], [0.5, 0.5], [1, 0.9]]);
// Sterkte 50: halverwege. 0,1 -> 0,05; 0,62 -> 0,56; 1,2 -> 1,1.
check("sterkte 50", pos(quantizeNotes(notes, 0.5, { strength: 50, ends: "start" })).map((x) => x[0]), [0.05, 0.56, 1.1]);
// Drempel 25% van 0,5 = 0,125: 0,1 en 0,12 blijven, 0,2 gaat.
check("drempel", pos(quantizeNotes(notes, 0.5, { safe: 25, ends: "start" })).map((x) => x[0]), [0.1, 0.62, 1]);
// Alleen gekozen noten.
check("alleen gekozen", pos(quantizeNotes(notes, 0.5, { ends: "start" }, new Set(["b"]))).map((x) => x[0]), [0.1, 0.5, 1.2]);
// Swing 100 op achtsten: de tweede achtste schuift een zesde tel op (triool: 0,5 + 0,5/3).
check("stap 1 met swing 100", r6(slotAt(1, 0.5, 100)), r6(0.5 + 0.5 / 3));
check("stap 2 zonder swing", slotAt(2, 0.5, 100), 1);
// 0,62 ligt bij de geswingde stap 0,6667.
check("dichtstbijzijnde met swing", nearestSlot(0.62, 0.5, 100), 1);
// 0,9 ligt dichter bij 1 (stap 2) dan bij 0,667.
check("dichtstbijzijnde voorbij de swing", nearestSlot(0.9, 0.5, 100), 2);
check("swing 50: de tweede achtste op 0,5833", pos(quantizeNotes([N("x", 0.55)], 0.5, { swing: 50, ends: "start" })).map((x) => x[0]), [r6(0.5 + 0.25 / 3)]);
// Swing volgt de tellen van het stuk: een blok dat een achtste later begint (base 0,5) heeft zijn eerste noot
// op een oneven stap, dus geswingd: 0,5 + 0,1667 - 0,5 = 0,1667.
check("swing met base", pos(quantizeNotes([N("x", 0.1)], 0.5, { swing: 100, ends: "start" }, undefined, 0.5)).map((x) => x[0]), [r6(0.5 / 3)]);
// Begin en eind met sterkte: nooit korter dan 1/64.
check("eind niet voor het begin", quantizeNotes([N("x", 0.24, 0.02)], 0.5, { strength: 50 })[0].length >= 1 / 64, true);

check("instellingen netjes", cleanQuantize({ strength: 100, swing: 0, safe: 80, ends: "both", input: false }), { safe: 50 });
check("instellingen bewaard", cleanQuantize({ strength: 50, swing: 25, ends: "start", input: true }), { strength: 50, swing: 25, ends: "start", input: true });

// Humanize met een vaste "willekeur": eerst +1 (tijd), dan -1 (aanslag), dan +0,5 (lengte).
const seq = [1, -1, 0.5];
let i = 0;
const h = humanizeNotes([N("a", 1, 1, 100)], { time: 0.1, vel: 10, len: 0.2 }, undefined, () => seq[i++ % 3]);
check("humanize", [r6(h[0].start), h[0].vel, r6(h[0].length)], [1.1, 90, 1.1]);
check("humanize niet voor nul", humanizeNotes([N("a", 0.01)], { time: 0.1, vel: 0, len: 0 }, undefined, () => -1)[0].start, 0);

// Groove uit aanslagen op een achtstenraster in een maat van 4 tellen: 8 stappen. Op stap 1 (0,5) twee keer
// 0,58 en 4,54 (afwijking 0,08 en 0,04, gemiddeld 0,06), op stap 0 precies op 0 en 4.
const g = grooveFrom([{ q: 0, v: 120 }, { q: 0.58, v: 70 }, { q: 4, v: 110 }, { q: 4.54, v: 80 }], 0.5, 4)!;
check("groove: 8 stappen", g.offs.length, 8);
check("groove: afwijking op stap 1", r6(g.offs[1]!), 0.06);
check("groove: stap 0 op het raster", g.offs[0], 0);
check("groove: lege stap", g.offs[2], null);
check("groove: aanslag op stap 1", g.vels[1], 75);
// Op een blok dat op tel 8 van het stuk begint (base 8): een noot op 0,52 (stap 17, slot 1) gaat naar 0,56;
// een noot op 1,05 (stap 2, geen groove) naar 1.
const gn = applyGroove([N("a", 0.52), N("b", 1.05)], g, 8);
check("groove toepassen", gn.map((n) => r6(n.start)), [0.56, 1]);
check("groove half", applyGroove([N("a", 0.5)], g, 0, undefined, 50).map((n) => r6(n.start)), [0.53]);
check("groove met aanslag", applyGroove([N("a", 0.5, 0.5, 100)], g, 0, undefined, 100, 100)[0].vel, 75);
// Een aanslag op 0,3 ligt het dichtst bij stap 1 (0,5): afwijking -0,2. Zonder aanslagen geen groove.
check("aanslag voor de stap", grooveFrom([{ q: 0.3 }], 0.5)!.offs.map((x) => (x === null ? null : r6(x))), [null, -0.2, null, null, null, null, null, null]);
check("zonder aanslagen geen groove", grooveFrom([], 0.5), null);

// Groove uit een drumpatroonblok (MIDI-lijst 2, punt 4). Hi-hat op de eerste vier zestienden, sterk-zacht-sterk-zacht,
// swing 0,6 op zestienden. Het blok begint op maat 2, dus tel 8. Een zestiende is 0,25 tel; swing 0,6 schuift elke
// tweede zestiende (0,6 - 0,5) * 2 * 0,25 = 0,05 tel naar achteren. Aanslag: 1 is 127, 0,5 is 63,5 dus 64.
const kit: DrumKit = {
  pads: [{ id: "h", sound: "hatClosed" }, { id: "k", sound: "kick", mute: true }],
  patterns: [{ id: "p", name: "Hats", steps: 16, swing: 0.6, swingOn: 16, hits: { h: [1, 0.5, 1, 0.5], k: [1] } }],
};
const dh = drumGrooveHits(kit, { id: "c", patternId: "p", start: 2, bars: 1 }, timeMap({ bpm: 120 }));
check("drumblok: slagen met swing, gedempte pad niet", dh.map((h) => [r6(h.q), h.v]), [[8, 127], [8.3, 64], [8.5, 127], [8.8, 64]]);
check("drumblok als groove: de swing op de tweede zestiende", grooveFrom(dh, 0.25)!.offs.slice(0, 4).map((x) => (x === null ? null : r6(x))), [0, 0.05, 0, 0.05]);
// Een lang blok telt alleen de eerste acht maten.
check("drumblok: hooguit acht maten", drumGrooveHits(kit, { id: "c", patternId: "p", start: 0, bars: 100 }, timeMap({ bpm: 120 })).length, 32);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt`);
  process.exit(1);
}
console.log("timing in de piano roll: alles klopt");
