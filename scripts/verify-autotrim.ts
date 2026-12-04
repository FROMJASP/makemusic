// Automation Trim en Off (docs/automation-modes.md): de rekensom en de schrijver, tegen waarden die met de hand zijn
// uitgeschreven. npx tsx scripts/verify-autotrim.ts
import { consumes, setAutoLanes } from "../src/lib/autoLive";
import { paramsOf, shiftPoints, trimPoints, type Automation, type AutoMode } from "../src/lib/automation";
import { AutoWriter } from "../src/lib/autoWrite";
import { autoOff, withModulators } from "../src/lib/modulators";
import type { SongData } from "../src/lib/song";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}
const P = (s: string) => s.split(" ").map((x) => { const [at, v] = x.split(":").map(Number); return { at, v }; });

// trimPoints: lijn van 0 dB op maat 0 naar -8 op maat 4 (dus -2 per maat). Verschil +2 dB van maat 1 tot 2, daarna
// blijft het +2 (het laatste verschil). Van maat 1 tot 3: op 1 is de lijn -2, op 2 -4, op 3 -6; plus 2 geeft 0, -2, -4.
check("trim: verschil bovenop de lijn", trimPoints(P("0:0 4:-8"), P("1:2 2:2"), 1, 3), P("1:0 2:-2 3:-4"));
check("trim: begrensd", trimPoints(P("0:0 4:-8"), P("1:2 2:2"), 1, 3, -100, -1), P("1:-1 2:-2 3:-4"));
// Een knik in de lijn binnen het stuk krijgt ook een punt: lijn 0 op 0, 0 op 2, -10 op 3; verschil +1. Op 1, 2, 3:
// 0+1, 0+1, -10+1.
check("trim: knik in de lijn blijft", trimPoints(P("0:0 2:0 3:-10"), P("1:1"), 1, 3), P("1:1 2:1 3:-9"));
check("schuiven: hele lijn +3", shiftPoints(P("0:0 4:-8"), 3), P("0:3 4:-5"));
check("schuiven: begrensd", shiftPoints(P("0:0 4:-8"), 3, -100, 1), P("0:1 4:-5"));

// De schrijver: spoor "a" met een volumelijn van 0 dB (maat 0) naar -8 (maat 4), 2 s per maat (terugglijden 0,25 s =
// 0,125 maat).
const run = (mode: AutoMode, lane: Automation | undefined, steps: (w: AutoWriter, id: string) => void) => {
  const got: unknown[] = [];
  const w = new AutoWriter({
    modeOf: (o) => (o === "a" ? mode : undefined),
    lanesOf: () => lane,
    staticOf: () => -6,
    paramOf: () => paramsOf([], true)[0],
    writeKeys: () => ["volume"],
    barDur: () => 2,
    preview: () => {},
    commit: (lanes, latch) => void got.push(lanes, latch),
  });
  w.setOwners(["a"]);
  steps(w, "a|volume");
  return got;
};
const line = { volume: P("0:0 4:-8") };
// Aanraken op maat 1 (de lijn staat daar op -2), naar +1 op 1,5 (verschil +3), loslaten op 2 (nog +1, dus +3).
// Geschreven: op 1 -2+0, op 1,5 -3+3 = 0, op 2 -4+3 = -1; dan terugglijden tot 2,125 naar de lijn (-4,25).
check("trim tijdens afspelen", run("trim", line, (w, i) => {
  w.begin(0); w.tick(1); w.start(i, -2); w.tick(1.5); w.move(i, 1); w.tick(2); w.end(i, 1); w.tick(3); w.finish(3);
}), [{ a: { volume: P("0:0 1:-2 1.5:0 2:-1 2.125:-4.25 4:-8") } }, []]);
check("trim zonder lijn schrijft niets", run("trim", undefined, (w, i) => {
  w.begin(0); w.tick(1); w.start(i, -6); w.move(i, 0); w.tick(2); w.end(i, 0); w.finish(2);
}), []);
// Stilstaand op maat 2 (lijn -4) de fader naar -1: de hele lijn 3 dB hoger.
check("trim bij stilstand schuift de hele lijn", run("trim", line, (w, i) => { w.tick(2); w.start(i, -4); w.end(i, -1); }), [{ a: { volume: P("0:3 4:-5") } }, []]);
check("off schrijft niets", run("off", line, (w, i) => {
  w.begin(0); w.tick(1); w.start(i, -2); w.move(i, 1); w.tick(2); w.end(i, 1); w.finish(2); w.tick(2); w.end(i, 0);
}), []);

// Knoppen: Off volgt niets, Trim alleen met een lijn.
setAutoLanes({ a: line, b: undefined, c: line }, { a: "trim", b: "trim", c: "off" });
check("knop: trim met lijn", consumes("a|volume"), true);
check("knop: trim zonder lijn zet gewoon de fader", consumes("b|volume"), false);
check("knop: off zet gewoon de fader", consumes("c|volume"), false);

// Off klinkt niet: de lijnen gaan niet mee naar motor en export (wel bewaard in het project).
const song = {
  key: { tonic: "C", mode: "major" }, bpm: 120, sections: [{ id: "s", name: "A", bars: [{ chord: "" }] }],
  tracks: [
    { id: "a", name: "A", channel: 0, armed: false, autoMode: "off", automation: line },
    { id: "b", name: "B", channel: 0, armed: false, automation: line },
  ],
  mix: { masterAutoMode: "off", masterAutomation: line },
} as unknown as SongData;
const heard = autoOff(song);
check("off: spoor zonder lijnen", ["automation" in heard.tracks![0], "automation" in heard.tracks![1]], [false, true]);
check("off: master zonder lijnen", "masterAutomation" in (heard.mix ?? {}), false);
check("off: het project zelf blijft", !!song.tracks![0].automation && !!song.mix!.masterAutomation, true);
check("off: ook via withModulators", "automation" in withModulators(song).tracks![0], false);
const plain = { ...song, tracks: [song.tracks![1]], mix: {} };
check("zonder off: hetzelfde project terug", autoOff(plain) === plain, true);

console.log(failures ? `${failures} FOUT` : "Trim en Off: alle controles kloppen.");
process.exit(failures ? 1 : 0);
