// Presets voor effecten (docs/presets.md): de regels van presetClean.ts en de ingebouwde presets uit presets.ts tegen
// waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-presets.ts
import { applyPreset, cleanParams, cleanPresetSync, fullParams, hasPresets, matchPreset, mergePresets, sameParams, type FxPreset } from "../src/lib/presetClean";
import { BUILT_IN_PRESETS } from "../src/lib/presets";
import { EFFECTS, type Effect, type EffectType } from "../src/lib/effects";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}
const fx = (type: EffectType, params: Record<string, number>): Effect => ({ id: "e1", type, params });

// Standaard plus preset: een compressor met alleen ratio 8 is threshold -18, ratio 8, attack 10, release 200, makeup 0.
check("compressor: de standaard met ratio 8", fullParams("comp", { ratio: 8 }), { threshold: -18, ratio: 8, attack: 10, release: 200, makeup: 0 });
// Bereik: ratio 50 wordt 20 (het maximum), threshold -90 wordt -60; een onbekende sleutel en NaN vallen weg.
check("compressor: begrensd, onbekend en NaN weg", cleanParams("comp", { ratio: 50, threshold: -90, foo: 3, attack: NaN }), { threshold: -60, ratio: 20 });
check("plug-in: geen presets", [hasPresets("plugin"), cleanParams("plugin", { a: 1 })], [false, {}]);

// Tune: de toonsoort hoort bij het stuk. Robot (speed 0, amount 100) op een Tune in G (7) mineur (1) houdt G mineur.
const robot = BUILT_IN_PRESETS.find((p) => p.type === "tune" && p.name === "Robot")!;
check("tune Robot houdt key en scale", applyPreset(fx("tune", { key: 7, scale: 1, speed: 20, amount: 50 }), robot).params, { speed: 0, amount: 100, key: 7, scale: 1 });
check("tune: key en scale zitten niet in een preset", cleanParams("tune", { key: 3, scale: 2, speed: 10 }), { speed: 10 });
check("tune Robot herkend in elke toonsoort", matchPreset("tune", { key: 5, scale: 2, speed: 0, amount: 100 }, BUILT_IN_PRESETS)?.name, "Robot");

// Herkennen: de compressor op Vocal (-20, 3, 5, 120, 4) is Vocal; makeup 4,5 is geen preset meer.
check("compressor Vocal herkend", matchPreset("comp", { threshold: -20, ratio: 3, attack: 5, release: 120, makeup: 4 }, BUILT_IN_PRESETS)?.name, "Vocal");
check("compressor bijna Vocal: geen", matchPreset("comp", { threshold: -20, ratio: 3, attack: 5, release: 120, makeup: 4.5 }, BUILT_IN_PRESETS), null);
check("ontbrekend is de standaard", sameParams("delay", { time: 375 }, { time: 375, feedback: 35, tone: 4000, mix: 25, dry: 100 }), true);
check("een andere soort verandert niets", applyPreset(fx("comp", { ratio: 2 }), robot).params, { ratio: 2 });

// EQ Telephone: band 1 (low cut) aan op 400 Hz, band 8 (high cut) aan op 3 kHz, band 4 (klok op 1 kHz) +4 dB; de rest
// zoals een nieuwe EQ (band 2 low shelf op 100 Hz, 0 dB).
{
  const tel = applyPreset(fx("eq", {}), BUILT_IN_PRESETS.find((p) => p.type === "eq" && p.name === "Telephone")!).params;
  check("EQ Telephone", [tel.b1on, tel.b1freq, tel.b8on, tel.b8freq, tel.b4freq, tel.b4gain, tel.b2type, tel.b2freq, tel.b2gain], [1, 400, 1, 3000, 1000, 4, 1, 100, 0]);
}

// De ingebouwde set: elk eigen effect heeft er minstens drie, elke waarde is een bekende parameter binnen zijn bereik
// (cleanParams verandert niets), elke naam komt per effect één keer voor, alle id's verschillen.
{
  const types = (Object.keys(EFFECTS) as EffectType[]).filter(hasPresets);
  check("minstens drie per effect", types.filter((t) => BUILT_IN_PRESETS.filter((p) => p.type === t).length < 3), []);
  check("alle waarden bekend en binnen bereik", BUILT_IN_PRESETS.filter((p) => JSON.stringify(cleanParams(p.type, p.params)) !== JSON.stringify(Object.fromEntries(Object.entries(p.params).sort((a, b) => EFFECTS[p.type].findIndex((s) => s.key === a[0]) - EFFECTS[p.type].findIndex((s) => s.key === b[0]))))).map((p) => `${p.type}:${p.name}`), []);
  check("namen per effect uniek", BUILT_IN_PRESETS.length, new Set(BUILT_IN_PRESETS.map((p) => `${p.type}:${p.name}`)).size);
  check("id's uniek", BUILT_IN_PRESETS.length, new Set(BUILT_IN_PRESETS.map((p) => p.id)).size);
  // Twee ingebouwde van hetzelfde effect mogen niet gelijk klinken (anders toont de knop de verkeerde naam).
  const dup = BUILT_IN_PRESETS.filter((p, i) => BUILT_IN_PRESETS.some((q, j) => j < i && q.type === p.type && sameParams(p.type, p.params, q.params)));
  check("geen twee gelijke", dup.map((p) => p.name), []);
}

// Bewaren met een account: alleen wat klopt komt erin.
{
  const raw = { own: [
    { id: "p1", name: " Mijn vocal ", type: "comp", params: { ratio: 2.5, foo: 1 } },
    { id: "p2", name: "", type: "comp", params: {} },
    { id: "p3", name: "Plug", type: "plugin", params: {} },
    { id: "p4", name: "Onbekend", type: "wah", params: {} },
    { id: 5, name: "Geen id", type: "comp", params: {} },
  ], deleted: ["x", 3] };
  check("schoonmaken", cleanPresetSync(raw), { own: [{ id: "p1", name: "Mijn vocal", type: "comp", params: { ratio: 2.5 } }], deleted: ["x"] });
}
// Samenvoegen: bij hetzelfde id wint de tweede, weggooien telt overal (ook een preset die de ander nog had).
{
  const p = (id: string, name: string): FxPreset => ({ id, name, type: "delay", params: { time: 200 } });
  const m = mergePresets({ own: [p("a", "Oud"), p("b", "B")], deleted: [] }, { own: [p("a", "Nieuw"), p("c", "C")], deleted: ["b"] });
  check("samenvoegen", [m.own.map((x) => `${x.id}:${x.name}`), m.deleted], [["a:Nieuw", "c:C"], ["b"]]);
  const again = mergePresets(m, { own: [p("b", "B terug")], deleted: [] });
  check("weggegooid komt niet terug", again.own.map((x) => x.id), ["a", "c"]);
}

if (failures) {
  console.log(`\nPresets: ${failures} fout(en)`);
  process.exit(1);
}
console.log("Presets: alle controles kloppen.");
