// VCA-faders (docs/vca.md): de som van de volumes in dB, het vouwen in de leden, demp en solo, en wat de motor krijgt.
// Tegen waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-vca.ts
import { withModulators } from "../src/lib/modulators";
import { buildSpec } from "../src/lib/nativeSpec";
import { audibleOf, canKey, canSend } from "../src/lib/sends";
import type { SongData, TrackSpec } from "../src/lib/song";
import { canVcaInto, laneAt, sumLanes, vcaChain, vcaOf, vcaOffset, vcaShown, withVcas } from "../src/lib/vca";
import { ownValue, setAutoBar, setVcaOffsets } from "../src/lib/autoLive";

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

// Een VCA in een VCA: a (-3) in V (-6), V in W (-4).
const nest = [T({ id: "a", vca: "V", volumeDb: -3 }), T({ id: "V", kind: "vca", vca: "W", volumeDb: -6 }), T({ id: "W", kind: "vca", volumeDb: -4 }), T({ id: "c" })];
const nsong = { ...song, tracks: nest } as SongData;
check("keten", [vcaChain(nest, nest[0]), vcaOf(nest, nest[1]), vcaChain(nest, nest[2])], [["V", "W"], "W", []]);
check("a: -3 - 6 - 4", withVcas(nsong).tracks![0].volumeDb, -13);
check("VCA's zelf ongemoeid", [withVcas(nsong).tracks![1] === nest[1], withVcas(nsong).tracks![2] === nest[2]], [true, true]);
// W met een lijn 0 naar -10 over twee maten: a krijgt -3 - 6 plus die lijn.
const wl = nest.map((t) => (t.id === "W" ? { ...t, automation: { volume: [{ at: 0, v: 0 }, { at: 2, v: -10 }] } } : t));
check("a met de lijn van W", withVcas({ ...song, tracks: wl } as SongData).tracks![0].automation?.volume, [{ at: 0, v: -9 }, { at: 2, v: -19 }]);
check("bijdrage van de VCA's", [vcaOffset(nest, nest[0]), vcaOffset(wl, wl[0])], [-10, [{ at: 0, v: -6 }, { at: 2, v: -16 }]]);
check("tussenstap niet begrensd", sumLanes([{ at: 0, v: 0 }, { at: 2, v: 12 }], 6, false), [{ at: 0, v: 6 }, { at: 2, v: 18 }]);
check("wat de fader toont", vcaShown(nest, nest[0]), [{ at: 0, v: -13 }]);
// +10 + 6 + 0 = 16, de fader houdt op bij +12.
const loud = [T({ id: "a", vca: "V", volumeDb: 10 }), T({ id: "V", kind: "vca", vca: "W", volumeDb: 6 }), T({ id: "W", kind: "vca" })];
check("tonen begrensd", vcaShown(loud, loud[0]), [{ at: 0, v: 12 }]);
check("niet in een VCA: niets te tonen", vcaShown(nest, nest[3]), null);
check("demp van W dempt a", ["a", "c"].filter(audibleOf(nsong, { W: true }, {})), ["c"]);
check("solo van W: a klinkt", ["a", "c"].filter(audibleOf(nsong, {}, { W: true })), ["a"]);
// Kringen: W in V terwijl V al in W zit mag niet; een gewoon spoor mag overal in, niet in zichzelf of een gewoon spoor.
check("kring geweigerd", [canVcaInto(nest, "W", "V"), canVcaInto(nest, "a", "W"), canVcaInto(nest, "V", "V"), canVcaInto(nest, "a", "c")], [false, true, false, false]);
const ring = [T({ id: "a", vca: "V" }), T({ id: "V", kind: "vca", vca: "W" }), T({ id: "W", kind: "vca", vca: "V" })];
check("een kring in een oud project houdt op", [vcaChain(ring, ring[0]), vcaChain(ring, ring[1])], [["V", "W"], ["W"]]);

// De fader van een lid: toont zijn stand plus de VCA's, slepen zet zijn eigen stand.
setVcaOffsets({ a: -10 });
check("eigen stand", [ownValue("a|volume", -13), ownValue("a|pan", 0.5), ownValue("b|volume", -2), ownValue(undefined, 3)], [-3, 0.5, -2, 3]);
check("eigen stand begrensd", ownValue("a|volume", 12), 12);
// Met een lijn: op maat 1 is de VCA -5, dus -8 getoond is -3 eigen.
setVcaOffsets({ a: [{ at: 0, v: 0 }, { at: 2, v: -10 }] });
setAutoBar(1);
check("eigen stand onder een lijn", ownValue("a|volume", -8), -3);
setVcaOffsets({});

console.log(failures ? `${failures} FOUT` : "VCA-faders: alle controles kloppen.");
process.exit(failures ? 1 : 0);
