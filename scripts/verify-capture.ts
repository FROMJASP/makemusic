// Controles voor Capture (src/lib/capture.ts): een tijdselectie op een spoor wordt een clip in de Clips-lijst.
// Draait in `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import type { Take } from "../src/db/schema";
import { captureNames, captureRange, captureRegion, clipPart, clipUsed, makeClips, suggestName } from "../src/lib/capture";
import { plainTime, type Region } from "../src/lib/regions";
import { timeMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const round = (x: number) => Math.round(x * 1e6) / 1e6;
const parts = (l: { takeId: string; offset: number; length: number; start: number }[]) => l.map((p) => [p.takeId, round(p.offset), round(p.length), round(p.start)]);
const R = (id: string, start: number, offset: number, length: number, extra: Partial<Region> = {}): Region => ({ id, takeId: "t", start, offset, length, fadeIn: 0, fadeOut: 0, ...extra });

// 120 bpm in 4/4: een maat is 2 seconden.
const rt = plainTime(timeMap({ bpm: 120 }));
// Region op maat 1, uit seconde 3 van het bestand, 6 seconden lang: maat 1 tot 4.
const a = R("a", 1, 3, 6);
check("midden uit een region", parts(captureRange([a], 2, 3, rt)), [["t", 5, 2, 2]]);
check("selectie begint voor de region", parts(captureRange([a], 0, 1.5, rt)), [["t", 3, 1, 1]]);
check("selectie loopt over het eind", parts(captureRange([a], 3.5, 9, rt)), [["t", 8, 1, 3.5]]);
check("van en tot omgedraaid", parts(captureRange([a], 3, 2, rt)), [["t", 5, 2, 2]]);
check("selectie om de hele region", parts(captureRange([a], 0, 10, rt)), [["t", 3, 6, 1]]);
// Twee regions (in omgekeerde volgorde gegeven): b op maat 0 uit seconde 0, een maat; c op maat 2 uit seconde 10, twee maten.
const b = R("b", 0, 0, 2);
const c = R("c", 2, 10, 4, { takeId: "u" });
check("twee regions, volgorde van de tijdlijn", parts(captureRange([c, b], 0.5, 3, rt)), [["t", 1, 1, 0.5], ["u", 10, 2, 2]]);
check("alleen het gat ertussen: niets", parts(captureRange([b, c], 1, 2, rt)), []);
// Een honderdste maat is 0,02 s, korter dan het minimum van 0,05 s.
check("te kort: niets", parts(captureRange([b], 0.99, 1, rt)), []);
// Gedempt doet mee.
check("gedempte region doet mee", parts(captureRange([R("m", 0, 0, 2, { mute: true })], 0, 0.5, rt)), [["t", 0, 1, 0]]);

// Tempowissel: 120 tot maat 2, daarna 60 (een maat is dan 4 s). Region op maat 1 uit seconde 0, 6 s: maat 1 tot 3.
// Maat 1,5 tot 2,5: een halve maat op 120 (1 s) plus een halve maat op 60 (2 s); begin in het bestand na 1 s.
const rtw = plainTime(timeMap({ bpm: 120, tempos: [{ bar: 2, bpm: 60 }] }));
check("over een tempowissel", parts(captureRange([R("w", 1, 0, 6)], 1.5, 2.5, rtw)), [["t", 1, 3, 1.5]]);
// Elastisch op 60 bpm in een stuk op 120: een tel is 1 s van het bestand, een maat 4 s. Maat 1 tot 2: seconde 4 tot 8.
check("elastische region", parts(captureRange([R("e", 0, 0, 8, { elastic: { bpm: 60 } })], 1, 2, rt)), [["t", 4, 4, 1]]);

check("hele region", captureRegion(R("x", 3, 1.25, 2.5)), { takeId: "t", offset: 1.25, length: 2.5 });

// Namen.
check("één naam", captureNames("Gtr", 1, []), ["Gtr"]);
check("naam bestaat al (hoofdletters tellen niet)", captureNames("Gtr", 1, ["gtr"]), ["Gtr 1"]);
check("drie namen, 2 bestaat al", captureNames("Gtr", 3, ["Gtr 2"]), ["Gtr 1", "Gtr 3", "Gtr 4"]);
check("lege naam", captureNames("   ", 1, []), ["Clip"]);
check("voorstel met volgnummer", suggestName("Take 3.wav", ["Take 3-01"]), "Take 3-02");
check("voorstel eerste", suggestName("Vox", []), "Vox-01");

let n = 0;
const made = makeClips([{ takeId: "t", offset: 1, length: 2 }, { takeId: "u", offset: 0, length: 1 }], ["A 1", "A 2"], () => `id${++n}`, new Date("2026-12-05T10:00:00Z"));
check("clips maken", made, [
  { id: "id1", takeId: "t", name: "A 1", offset: 1, length: 2, createdAt: "2026-12-05T10:00:00.000Z" },
  { id: "id2", takeId: "u", name: "A 2", offset: 0, length: 1, createdAt: "2026-12-05T10:00:00.000Z" },
]);

// Wat er achter een id uit de Clips zit. Take van 10 s met een verschuiving van 200 ms.
const take = { id: "t", name: "Gtr", durationMs: 10000, offsetMs: 200 } as Take;
const cap = (id: string, offset: number, length: number) => ({ id, takeId: "t", name: id, offset, length, createdAt: "" });
const part = (p: ReturnType<typeof clipPart>) => p && [p.take.id, round(p.offset), round(p.length)];
check("een gewone take", part(clipPart("t", [take], [])), ["t", 0.2, 9.8]);
check("een gecapturede clip", part(clipPart("k", [take], [cap("k", 2, 3)])), ["t", 2, 3]);
check("clip langer dan het bestand", part(clipPart("k", [take], [cap("k", 8, 5)])), ["t", 8, 2]);
check("clip voorbij het eind", part(clipPart("k", [take], [cap("k", 12, 1)])), ["t", 9.95, 0.05]);
check("onbekend", clipPart("x", [take], [cap("k", 0, 1)]), null);
check("take weggegooid", clipPart("k", [], [cap("k", 0, 1)]), null);

// Ligt hij op de tijdlijn? Region uit seconde 0 tot 2 van take t.
const onTl = [R("r", 0, 0, 2)];
check("overlapt: gebruikt", clipUsed({ takeId: "t", offset: 1, length: 2 }, onTl), true);
check("raakt alleen: niet gebruikt", clipUsed({ takeId: "t", offset: 2, length: 1 }, onTl), false);
check("andere take: niet gebruikt", clipUsed({ takeId: "u", offset: 0, length: 1 }, onTl), false);

if (failures) {
  console.log(`\n${failures} controle(s) van Capture fout`);
  process.exit(1);
}
console.log("Capture: alle controles kloppen");
