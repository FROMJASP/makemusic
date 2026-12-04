// Controles voor de scripts (docs/scripting.md). Draait in `pnpm verify:theory`. Dezelfde API-code (API_SRC) als de
// worker; verwachte uitkomsten met de hand.

import { checkResult, cleanActions, cleanScripts, EXAMPLES, missingPerms, refused, requestedPerms, runScriptHere, withKey, type ScriptContext } from "../src/lib/scripting";
import type { SongData } from "../src/lib/song";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

const song = (): SongData => ({
  key: { tonic: "C", mode: "major" },
  bpm: 120,
  sections: [{ id: "a", name: "A", bars: [{ chord: "" }, { chord: "" }] }],
  tracks: [
    { id: "g", name: "Guitar", channel: 0, armed: false },
    { id: "v", name: "Lead vox", channel: 1, armed: false },
    { id: "k", name: "Keys", channel: 0, armed: false },
  ],
  regions: {
    g: [{ id: "r1", takeId: "t", start: 0, offset: 0, length: 0.1, fadeIn: 0, fadeOut: 0 }, { id: "r2", takeId: "t", start: 1, offset: 0, length: 2, fadeIn: 0, fadeOut: 0 }],
    v: [{ id: "r3", takeId: "t", start: 0, offset: 0, length: 0.15, fadeIn: 0, fadeOut: 0 }],
  },
  midiClips: { k: [{ id: "m", start: 0, bars: 1, notes: [{ id: "n1", pitch: 60, start: 0, length: 1, vel: 100 }, { id: "n2", pitch: 120, start: 1, length: 1, vel: 100 }] }] },
});
const ctx = (tracks: string[] = []): ScriptContext => ({ selection: { tracks, from: null, to: null, cursor: 0 } });
const ex = (id: string) => EXAMPLES.find((x) => x.id === id)!.code;

async function main() {
  // Sporen nummeren, twee keer achter elkaar: geen dubbele nummers.
  let r = await runScriptHere(ex("ex-number"), song(), ctx());
  if (r.ok) r = await runScriptHere(ex("ex-number"), r.song, ctx());
  check("nummeren", r.ok && r.song.tracks!.map((t) => t.name), ["1 Guitar", "2 Lead vox", "3 Keys"]);

  r = await runScriptHere(ex("ex-colors"), song(), ctx());
  check("kleuren op naam", r.ok && r.song.tracks!.map((t) => t.color ?? null), ["#46a758", "#e5484d", "#8e4ec6"]);

  // Korte regions dempen: zonder selectie alle sporen (r1 0,1 s en r3 0,15 s), met selectie alleen die.
  r = await runScriptHere(ex("ex-short"), song(), ctx());
  check("kort dempen, alle sporen", r.ok && [r.song.regions!.g.map((x) => !!x.mute), r.song.regions!.v.map((x) => !!x.mute), r.logs], [[true, false], [true], ["Muted 2 regions"]]);
  r = await runScriptHere(ex("ex-short"), song(), ctx(["v"]));
  check("kort dempen, selectie", r.ok && [r.song.regions!.g.map((x) => !!x.mute), r.song.regions!.v.map((x) => !!x.mute)], [[false, false], [true]]);

  // Octaaf omhoog op de gekozen sporen, nooit boven 127.
  r = await runScriptHere(ex("ex-octave"), song(), ctx(["k"]));
  check("octaaf omhoog", r.ok && r.song.midiClips!.k[0].notes.map((n) => n.pitch), [72, 127]);

  // De API: toevoegen, weghalen, selectie alleen lezen, lijsten aanmaken.
  r = await runScriptHere(`const t = ohmydaw.addTrack("Pad"); ohmydaw.regions(t.id).push({ id: ohmydaw.uid(), takeId: "t", start: 2, offset: 0, length: 1, fadeIn: 0, fadeOut: 0 }); ohmydaw.removeTrack("g"); log(ohmydaw.track("Keys").id, ohmydaw.selection.tracks.length);`, song(), ctx(["k"]));
  check("api", r.ok && [r.song.tracks!.map((t) => t.name), Object.values(r.song.regions!).map((l) => l.length), r.logs], [["Lead vox", "Keys", "Pad"], [2, 1, 1], ["k 1"]]);
  r = await runScriptHere(`ohmydaw.selection.tracks.push("x");`, song(), ctx(["k"]));
  check("selectie is alleen lezen", r.ok, false);

  // Het origineel blijft onaangeraakt; een fout verandert niets.
  const s0 = song();
  await runScriptHere(`project.tracks.length = 0;`, s0, ctx());
  check("kopie, origineel blijft", s0.tracks!.length, 3);
  r = await runScriptHere(`project.bpm = 40; throw new Error("stop");`, song(), ctx());
  check("fout", !r.ok && r.error, "stop");

  // Controle van de uitkomst.
  const bad = async (code: string) => {
    const x = await runScriptHere(code, song(), ctx());
    return x.ok ? "ok" : x.error;
  };
  check("dubbele id", await bad(`project.tracks.push({ ...project.tracks[0] });`), "Two tracks with the id g");
  check("spoor zonder id", await bad(`project.tracks[0].id = 5;`), "Every track needs an id");
  check("tempo", await bad(`project.bpm = "fast";`), "bpm must be a number from 1 to 999");
  check("delen", await bad(`delete project.sections;`), "sections must be a list with bars");
  check("regions per spoor", await bad(`project.regions.g = {};`), "regions must hold a list per track");
  check("geen project", checkResult(song(), null).ok, false);
  check("functies vallen weg", await runScriptHere(`project.tracks[0].f = () => 1;`, song(), ctx()).then((x) => x.ok && "f" in x.song.tracks![0]), false);
  check("kring", checkResult(song(), (() => { const o: Record<string, unknown> = { ...song() }; o.self = o; return o; })()).ok, false);

  // Van elders laden weigeren.
  check("import()", refused(`await import("https://x")`), "import");
  check("import from", refused(`import x from "y"`), "import");
  check("woord import mag", refused(`log("important", "imports")`), null);

  // Opslag: voorbeelden in een nieuwe lijst, toetsen uniek.
  check("nieuwe lijst = voorbeelden", cleanScripts(undefined).map((x) => x.id), EXAMPLES.map((x) => x.id));
  check("rommel eruit", cleanScripts([{ id: "a", name: "A", code: "", key: "" }, { id: 1 }, null]), [{ id: "a", name: "A", code: "" }]);
  const two = withKey(withKey(cleanScripts(undefined), "ex-number", "Mod+Alt+1"), "ex-colors", "Mod+Alt+1");
  check("een toets bij één script", two.filter((x) => x.key).map((x) => x.id), ["ex-colors"]);
  check("toets weg", withKey(two, "ex-colors", null).some((x) => x.key), false);

  // v2: rechten. Een script vraagt ze bovenaan; zonder recht is de functie er niet.
  check("rechten lezen", requestedPerms("// @allow transport, selection\nlog(1)"), { perms: ["transport", "selection"], unknown: [] });
  check("onbekend recht", requestedPerms("//@allow net transport").unknown, ["net"]);
  check("niet midden in een regel", requestedPerms("log('// @allow transport')").perms, []);
  check("ontbrekend", missingPerms({ id: "x", name: "x", code: "// @allow transport, selection", granted: ["transport"] }), ["selection"]);
  const tctx = (perms: ScriptContext["perms"]): ScriptContext => ({ ...ctx(["k"]), perms, transport: { playing: false, position: 2.5, seconds: 5, bpm: 120, loop: null }, selected: { regions: { g: ["r2"] }, clips: {} } });
  r = await runScriptHere(`log(typeof ohmydaw.play, typeof ohmydaw.transport, typeof ohmydaw.select, typeof ohmydaw.selection.regions);`, song(), tctx([]));
  check("zonder rechten geen transport of selectie", r.ok && r.logs, ["undefined undefined undefined undefined"]);
  r = await runScriptHere(`ohmydaw.setLoop(2, 4); ohmydaw.locate(ohmydaw.transport.position); ohmydaw.play(); ohmydaw.select({ regions: ohmydaw.selection.regions, from: 2, to: 4 }); log(ohmydaw.transport.bpm);`, song(), tctx(["transport", "selection"]));
  check("handelingen in volgorde", r.ok && [r.actions, r.logs], [[{ type: "loop", from: 2, to: 4 }, { type: "locate", bar: 2.5 }, { type: "play" }, { type: "select", from: 2, to: 4, regions: { g: ["r2"] } }], ["120"]]);
  r = await runScriptHere(`ohmydaw.play();`, song(), tctx(["selection"]));
  check("play zonder recht: fout", r.ok, false);
  check("handelingen zonder recht vallen weg", cleanActions([{ type: "play" }, { type: "select", tracks: ["a"] }], ["selection"]), [{ type: "select", tracks: ["a"] }]);
  check("rommel eruit", cleanActions([{ type: "locate", bar: "x" }, { type: "loop", from: 4, to: 2 }, { type: "boom" }, null], ["transport"]), []);
  r = await runScriptHere(EXAMPLES.find((x) => x.id === "ex-loop")!.code, song(), tctx(["transport", "selection"]));
  check("voorbeeld: lus om de gekozen region", r.ok && r.actions, [{ type: "loop", from: 1, to: 2 }, { type: "locate", bar: 1 }, { type: "play" }]);

  if (failures) {
    console.log(`scripts: ${failures} fout(en)`);
    process.exit(1);
  }
  console.log("scripts: alle controles kloppen.");
}
void main();
