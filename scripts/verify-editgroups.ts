// Controles voor bewerkgroepen (stap 6 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import { edgeFor, partnersOf, type Span } from "../src/lib/editGroups";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
// Drums: kick en snare in groep "g" (samen bewerken), overhead in groep "h" (niet samen), bas zonder groep.
const group: Record<string, string | null> = { kick: "g", snare: "g", oh: null, bass: null };
const S = (key: string, track: string, start: number, end: number): Span => ({ key, track, start, end });
const spans = [
  S("r:kick:1", "kick", 0, 4),
  S("r:kick:2", "kick", 4, 8),
  S("r:snare:1", "snare", 0, 4),
  S("r:snare:2", "snare", 3.5, 6),
  S("r:snare:3", "snare", 8, 9),
  S("r:oh:1", "oh", 0, 4),
  S("r:bass:1", "bass", 0, 4),
];
const g = (t: string) => group[t] ?? null;
// Kick 0 tot 4: de snare-stukken die ermee overlappen (0 tot 4 en 3,5 tot 6), niet zijn eigen spoor, niet de rest.
check("partners", partnersOf(spans[0], spans, g), ["r:snare:1", "r:snare:2"]);
// Kick 4 tot 8: snare 3,5 tot 6; snare 8 tot 9 raakt alleen de rand.
check("rand telt niet", partnersOf(spans[1], spans, g), ["r:snare:2"]);
check("zonder groep niets", partnersOf(spans[6], spans, g), []);
// Randen: het begin naar 1 geldt voor een partner van 0 tot 4, niet voor een die op 0,5 al ophoudt.
check("begin mee", edgeFor("start", 1, { start: 0, end: 4 }), 1);
check("begin voorbij het eind niet", edgeFor("start", 1, { start: 0, end: 0.5 }), null);
check("eind mee", edgeFor("end", 3, { start: 0, end: 4 }), 3);
check("eind voor het begin niet", edgeFor("end", 3, { start: 3.5, end: 6 }), null);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt`);
  process.exit(1);
}
console.log("bewerkgroepen: alles klopt");
