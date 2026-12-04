// Cue-mixen (docs/cue.md): welke uitgangsparen er zijn, wat de motor krijgt en hoe meeluisteren in een cue gaat,
// tegen waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-cue.ts
import { cueChannel, cueSends, monitorCues, outLabel, outputPairs, trackCue } from "../src/lib/cue";
import { buildSpec } from "../src/lib/nativeSpec";
import type { SongData, TrackSpec } from "../src/lib/song";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

// Kanalen vanaf nul: 0-1 is de master. Een kaart met 8 uitgangen heeft 3-4, 5-6 en 7-8 erbij; met 7 niet 7-8.
check("paren bij 8 uitgangen", outputPairs(8), [2, 4, 6]);
check("paren bij 7 uitgangen", outputPairs(7), [2, 4]);
check("paren bij 2 uitgangen", outputPairs(2), []);
check("namen", [outLabel(2), outLabel(6)], ["Out 3-4", "Out 7-8"]);
check("doelen lezen", [cueChannel("out:4"), cueChannel("out:0"), cueChannel("out:x"), cueChannel("abc"), cueChannel("out:2.5")], [4, null, null, null, null]);
check("eigen paar, niet in een groep", [trackCue({ output: 4 }, false), trackCue({ output: 4 }, true), trackCue({ output: 0 }, false), trackCue({}, false)], [4, null, null, null]);
check("cue-sends zonder uitgezette en zonder sporen", cueSends({ sends: [{ id: "1", to: "out:2" }, { id: "2", to: "aux" }, { id: "3", to: "out:4", off: true }] }).map((x) => x.id), ["1"]);

// Meeluisteren. Fader -6 dB. Pre-fader send naar 3-4 op -3 dB: -3. Post-fader send naar 5-6 op -2 dB: -2 + -6 = -8.
const tr = { pan: 0.5, sends: [{ id: "a", to: "out:2", db: -3, pre: true, pan: -1 }, { id: "b", to: "out:4", db: -2 }, { id: "c", to: "aux" }] };
check("meeluisteren: sends", monitorCues(tr, false, -6), { cues: [{ ch: 2, volumeDb: -3, pan: -1 }, { ch: 4, volumeDb: -8, pan: 0 }] });
// Speelt het spoor zelf in 5-6: niet in de master, eerst zijn eigen paar met fader en pan; de send naar 5-6 telt niet nog eens.
check("meeluisteren: eigen paar", monitorCues({ ...tr, output: 4 }, false, -6), { main: false, cues: [{ ch: 4, volumeDb: -6, pan: 0.5 }, { ch: 2, volumeDb: -3, pan: -1 }] });
check("meeluisteren: zonder cue niets erbij", monitorCues({ pan: 0 }, false, 0), {});

// Naar de motor: a met een send naar 3-4 en naar de aux x; h speelt in 5-6; g is een groep met lid m dat 7-8 kiest
// (een lid speelt in zijn groep: geen out). De sends naar sporen gaan zoals altijd.
const T = (t: Partial<TrackSpec>): TrackSpec => ({ name: t.id!, channel: 0, armed: false, ...t }) as TrackSpec;
const song = {
  title: "t", bpm: 120, sections: [{ name: "A", bars: [{ chords: [] }, { chords: [] }] }],
  tracks: [
    T({ id: "a", sends: [{ id: "s1", to: "out:2", db: -3, pre: true }, { id: "s2", to: "x" }] }),
    T({ id: "x" }),
    T({ id: "h", output: 4 }),
    T({ id: "g", kind: "group" }),
    T({ id: "m", group: "g", output: 6 }),
  ],
} as unknown as SongData;
const spec = buildSpec({ song, takes: [], stems: {}, audible: () => true, fx: true });
const of = (id: string) => spec.tracks.find((t) => t.id === id)!;
check("motor: sends van a (spoor en paar)", of("a").sends?.map((x) => [x.to, x.db, x.pre]), [["x", 0, false], ["out:2", -3, true]]);
check("motor: h speelt in 5-6", of("h").out, 4);
check("motor: lid van een groep geen out", [of("m").bus, "out" in of("m")], ["g", false]);
check("motor: x zonder out", "out" in of("x"), false);

console.log(failures ? `${failures} FOUT` : "Cue-mixen: alle controles kloppen.");
process.exit(failures ? 1 : 0);
