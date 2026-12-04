// VCA-faders (docs/vca.md): de som van de volumes in dB, het vouwen in de leden, demp en solo, en wat de motor krijgt.
// Tegen waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-vca.ts
import { withModulators } from "../src/lib/modulators";
import { buildSpec } from "../src/lib/nativeSpec";
import { audibleOf, canKey, canSend } from "../src/lib/sends";
import type { SongData, TrackSpec } from "../src/lib/song";
import { laneAt, sumLanes, vcaOf, withVcas } from "../src/lib/vca";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

// Een lijn lezen: -6 op maat 0 naar 0 op maat 2.
const ramp = [{ at: 0, v: -6 }, { at: 2, v: 0 }];
check("halverwege", laneAt(ramp, 1, 1), -3);
check("voor het eerste punt vlak", laneAt(ramp, -1, 1), -6);
check("na het laatste punt vlak", laneAt(ramp, 3, -1), 0);
const jump = [{ at: 1, v: 0 }, { at: 1, v: -10 }];
check("sprong: ervoor en erna", [laneAt(jump, 1, -1), laneAt(jump, 1, 1)], [0, -10]);

// De som.
check("twee getallen: geen lijn", sumLanes(-3, -6), null);
check("lijn plus getal", sumLanes([{ at: 0, v: 0 }, { at: 4, v: -12 }], -6), [{ at: 0, v: -6 }, { at: 4, v: -18 }]);
// Punten op 0, 2 en 4: 0+6, -6+6, -12+6.
check("twee lijnen: een punt op elke plek", sumLanes([{ at: 0, v: 0 }, { at: 4, v: -12 }], [{ at: 2, v: 6 }]), [{ at: 0, v: 6 }, { at: 2, v: 0 }, { at: 4, v: -6 }]);
// 6 naar 18 tussen maat 0 en 2: kruist +12 op maat 1, daarna begrensd op 12.
check("boven de fader: punt op de kruising", sumLanes([{ at: 0, v: 0 }, { at: 2, v: 12 }], 6), [{ at: 0, v: 6 }, { at: 1, v: 12 }, { at: 2, v: 12 }]);
check("sprong blijft een sprong", sumLanes(jump, 2), [{ at: 1, v: 2 }, { at: 1, v: -8 }]);

// Het project: a (-3 dB) en b (lijn) in VCA V (-6 dB), b ook in groep G, c los.
const T = (t: Partial<TrackSpec>): TrackSpec => ({ name: t.id!, channel: 0, armed: false, ...t }) as TrackSpec;
const tracks = [
  T({ id: "a", vca: "V", volumeDb: -3 }),
  T({ id: "b", vca: "V", group: "G", automation: { volume: ramp } }),
  T({ id: "c", volumeDb: -1 }),
  T({ id: "G", kind: "group" }),
  T({ id: "V", kind: "vca", volumeDb: -6 }),
  T({ id: "x", vca: "weg" }),
];
const song = { title: "t", bpm: 120, sections: [{ name: "A", bars: [{ chords: [] }, { chords: [] }, { chords: [] }, { chords: [] }] }], tracks } as unknown as SongData;
check("VCA van een spoor", tracks.map((t) => vcaOf(tracks, t)), ["V", "V", null, null, null, null]);
const f = withVcas(song).tracks!;
check("a: -3 plus -6, geen lijn", [f[0].volumeDb, f[0].automation?.volume ?? null], [-9, null]);
check("b: zijn lijn min 6", f[1].automation?.volume, [{ at: 0, v: -12 }, { at: 2, v: -6 }]);
check("c, de VCA en een spoor met een verdwenen VCA blijven", [f[2] === tracks[2], f[4] === tracks[4], f[5] === tracks[5]], [true, true, true]);
check("zonder VCA's hetzelfde project", withVcas({ ...song, tracks: [tracks[2]] }).tracks![0] === tracks[2], true);

// Een lijn op de VCA: 0 op maat 1 naar -12 op maat 3.
const withLane = { ...song, tracks: tracks.map((t) => (t.id === "V" ? { ...t, automation: { volume: [{ at: 1, v: 0 }, { at: 3, v: -12 }] } } : t)) };
const g = withVcas(withLane).tracks!;
check("a: -3 plus de lijn van V", g[0].automation?.volume, [{ at: 1, v: -3 }, { at: 3, v: -15 }]);
// b: maat 0: -6+0, 1: -3+0, 2: 0-6, 3: 0-12.
check("b: twee lijnen opgeteld", g[1].automation?.volume, [{ at: 0, v: -6 }, { at: 1, v: -3 }, { at: 2, v: -6 }, { at: 3, v: -12 }]);
check("via withModulators (motor en export)", withModulators(withLane).tracks![1].automation?.volume, g[1].automation?.volume);

// Demp en solo.
const heard = (mute: Record<string, boolean>, solo: Record<string, boolean>) => ["a", "b", "c", "G"].filter(audibleOf(song, mute, solo));
check("VCA gedempt: a en b stil", heard({ V: true }, {}), ["c", "G"]);
check("VCA solo: a, b en de groep van b", heard({}, { V: true }), ["a", "b", "G"]);
check("VCA solo, a gedempt", heard({ a: true }, { V: true }), ["b", "G"]);

// Geen bus: geen send of sleutel van of naar een VCA.
check("send naar een VCA", canSend(song, "c", "V"), false);
check("sleutel van een VCA", canKey(song, "c", "V"), false);

// De motor: a speelt op -9 dB, de VCA is een stil spoor zonder bus.
const spec = buildSpec({ song, takes: [], stems: {}, audible: () => true, fx: true });
const of = (id: string) => spec.tracks.find((t) => t.id === id);
check("motor: a op -9 dB", of("a")?.volumeDb, -9);
check("motor: VCA stil, geen bus", [of("V")?.isBus ?? false, of("V")?.regions.length ?? 0], [false, 0]);

console.log(failures ? `${failures} FOUT` : "VCA-faders: alle controles kloppen.");
process.exit(failures ? 1 : 0);
