// Controles voor fadevormen en crossfades (stap 2 van docs/regions-ux.md). Draait in `pnpm verify:theory`.
// De verwachte waarden zijn met de hand uitgerekend, niet overgetypt uit de code.

import { bendBy, cleanShape, fadeEnv, fadeKnots, FADE_STEPS, isLinear, presetOf, shapeGain } from "../src/lib/fadeShape";
import { crossfade, placeWithXfade, plainTime, regionEnd, type Region } from "../src/lib/regions";
import { constantMap } from "../src/lib/tempoMap";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
const near = (name: string, a: number, e: number, tol = 1e-6) => check(name, Math.abs(a - e) < tol ? e : a, e);

// ------------------------------------------------------------ vormen
// Recht: x. Gelijk vermogen: sin(45°) = 0,7071068 op de helft. Buiging 1 (k = 6) op de helft:
// (e^3 - 1) / (e^6 - 1) = 19,085537 / 402,428793 = 0,0474259. Buiging -1: (e^-3 - 1) / (e^-6 - 1)
// = -0,950213 / -0,997521 = 0,9525741. S-curve op een kwart: 0,5 * h(0,5) met k = 3,6:
// (e^1,8 - 1) / (e^3,6 - 1) = 5,049647 / 35,598234 = 0,1418509, de helft is 0,0709254.
near("recht op 0,3", shapeGain(undefined, 0.3), 0.3);
near("gelijk vermogen op de helft", shapeGain({ kind: "eqp" }, 0.5), 0.7071068);
near("buiging 1 op de helft", shapeGain({ kind: "curve", bend: 1 }, 0.5), 0.0474259);
near("buiging -1 op de helft", shapeGain({ kind: "curve", bend: -1 }, 0.5), 0.9525741);
near("S-curve 0,6 op een kwart", shapeGain({ kind: "s", bend: 0.6 }, 0.25), 0.0709254);
near("S-curve 0,6 op de helft", shapeGain({ kind: "s", bend: 0.6 }, 0.5), 0.5);
near("S-curve symmetrisch: driekwart", shapeGain({ kind: "s", bend: 0.6 }, 0.75), 1 - 0.0709254);
check("randen", [shapeGain({ kind: "curve", bend: 0.6 }, 0), shapeGain({ kind: "curve", bend: 0.6 }, 1), shapeGain({ kind: "s", bend: -0.5 }, 1)], [0, 1, 1]);
check("recht of geen vorm is recht", [isLinear(undefined), isLinear({ kind: "curve", bend: 0 }), isLinear({ kind: "eqp" })], [true, true, false]);
check("voorinstellingen herkennen", [presetOf(undefined), presetOf({ kind: "curve", bend: -0.6 }), presetOf({ kind: "s", bend: 0.6 }), presetOf({ kind: "curve", bend: 0.3 })], ["linear", "log", "s", null]);
check("buigen vanaf recht", bendBy(undefined, 0.1), { kind: "curve", bend: 0.1 });
check("terug naar recht is geen vorm", bendBy({ kind: "curve", bend: 0.1 }, -0.1), undefined);
check("gelijk vermogen buigen wordt een curve", bendBy({ kind: "eqp" }, 0.1), { kind: "curve", bend: -0.5 });
check("buigen stopt op 1", bendBy({ kind: "s", bend: 0.95 }, 0.1), { kind: "s", bend: 1 });
check("opschonen", [cleanShape({ kind: "curve", bend: 0 }), cleanShape({ kind: "eqp", bend: 3 })], [undefined, { kind: "eqp" }]);

// ------------------------------------------------------------ het volume in een region
// Region van 4 s, fade in 1 s gelijk vermogen, fade uit 2 s recht.
const f = { length: 4, fadeIn: 1, fadeOut: 2, fadeInShape: { kind: "eqp" as const } };
near("fade in op 0,5 s", fadeEnv(f, 0.5), 0.7071068);
near("fade uit op 3 s (recht, halverwege)", fadeEnv(f, 3), 0.5);
near("ertussen", fadeEnv(f, 1.5), 1);
near("fade uit driekwart van het eind", fadeEnv(f, 2.5), 0.75);
// Knikken: recht een punt per fade (het eind), gebogen FADE_STEPS.
check("knikken recht", fadeKnots({ length: 4, fadeIn: 1, fadeOut: 2 }), [1, 2]);
check("knikken gebogen", fadeKnots(f).length, FADE_STEPS + 1);
near("eerste knik gebogen", fadeKnots(f)[0], 1 / FADE_STEPS);

// ------------------------------------------------------------ crossfades
// 120 BPM: een maat is 2 s. A op maat 0 (4 s), B rakend op maat 2 (4 s, vanaf 2 s in zijn bestand).
const T = plainTime(constantMap(120));
const R = (id: string, extra: Partial<Region>): Region => ({ id, takeId: "t", start: 0, offset: 0, length: 4, fadeIn: 0, fadeOut: 0, ...extra });
const src = () => 20;
const A = R("A", {});
const B = R("B", { start: 2, offset: 2 });
const xp = crossfade([A, B], "B", 0.1, T, src, "power");
check("gelijk vermogen: vormen", [xp[0].fadeOutShape, xp[1].fadeInShape], [{ kind: "eqp" }, { kind: "eqp" }]);
near("gelijk vermogen: lengte", xp[1].fadeIn, 0.1);
const xg = crossfade(xp, "B", 0.1, T, src, "gain");
check("gelijke versterking: geen vorm", [xg[0].fadeOutShape, xg[1].fadeInShape], [undefined, undefined]);
check("weghalen: geen vorm", crossfade(xp, "B", 0, T, src, "power").map((r) => [r.fadeIn, r.fadeOut, r.fadeInShape ?? null, r.fadeOutShape ?? null]), [[0, 0, null, null], [0, 0, null, null]]);

// Automatisch: N (3 s, maat 1,5 tot 3) valt over A (maat 0 tot 2) en B (maat 2,5 tot 4,5).
// Links: A wordt bijgesneden tot 1,5 en krijgt een crossfade van 0,1 s met N (0,05 s elk kant op);
// rechts net zo met B.
const B2 = R("B", { start: 2.5, offset: 2 });
const N = R("N", { start: 1.5, offset: 5, length: 3 });
const auto = placeWithXfade([A, B2, N], N, T, 0.1, src, "power");
const byId = (id: string) => auto.find((r) => r.id === id || r.id.startsWith(id + "-"))!;
near("auto: N begint 0,05 s eerder", byId("N").start, 1.5 - 0.025);
near("auto: N fade in 0,1 s", byId("N").fadeIn, 0.1);
near("auto: A loopt 0,05 s door", regionEnd(byId("A"), T), 1.5 + 0.025);
near("auto: N fade uit 0,1 s", byId("N").fadeOut, 0.1);
near("auto: B begint 0,05 s voor het eind van N", byId("B").start, 3 - 0.025);
check("auto: drie regions, rechter aan de naad", auto.length, 3);
check("auto: vormen gelijk vermogen", [byId("A").fadeOutShape, byId("N").fadeInShape, byId("N").fadeOutShape], [{ kind: "eqp" }, { kind: "eqp" }, { kind: "eqp" }]);
// Zonder overlap (er los naast): geen crossfade.
const loose = placeWithXfade([A], R("N", { start: 3, length: 2 }), T, 0.1, src, "power");
check("los ernaast: niets veranderd", loose.map((r) => [r.id, r.start, r.fadeIn, r.fadeOut]), [["A", 0, 0, 0], ["N", 3, 0, 0]]);
// Vergrendeld eronder: geen crossfade (en heel).
const lockedUnder = placeWithXfade([{ ...A, locked: true }], N, T, 0.1, src, "power");
check("vergrendeld eronder: geen crossfade", lockedUnder.map((r) => [r.id, r.start, r.length, r.fadeIn]), [["A", 0, 4, 0], ["N", 1.5, 3, 0]]);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (fadevormen en crossfades)`);
  process.exit(1);
}
console.log("fadevormen en crossfades: alles klopt");
