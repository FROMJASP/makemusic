// Strook-presets (docs/strippresets.md): stripPreset.ts en het samenvoegen in presetClean.ts, tegen waarden die met de
// hand zijn uitgeschreven. npx tsx scripts/verify-strippresets.ts
import { cleanPresetSync, mergePresets } from "../src/lib/presetClean";
import type { TrackSpec } from "../src/lib/song";
import { applyStrip, cleanStrip, cleanStrips, stripFrom } from "../src/lib/stripPreset";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (verwacht ${JSON.stringify(expected)})`}`);
}

// Zang met een compressor die sleutelt op Kick, een EQ, een send van -6 dB naar Reverb (pre) en -3 dB fader, pan 0,25.
const vox: TrackSpec = {
  id: "vox", name: "Vocal", channel: 0, armed: false, volumeDb: -3, pan: 0.25, phase: true,
  inserts: [
    { id: "c1", type: "comp", params: { threshold: -20 }, sidechain: { from: "kick" } },
    { id: "e1", type: "eq", params: { b1on: 1 } },
  ],
  sends: [{ id: "s1", to: "verb", db: -6, pre: true }],
  automation: { volume: [{ at: 0, v: -3 }], "fx:c1:threshold": [{ at: 0, v: -20 }], "send:s1": [{ at: 0, v: -6 }] },
};
const kick: TrackSpec = { id: "kick", name: "Kick", channel: 1, armed: false };
const verb: TrackSpec = { id: "verb", name: "Reverb", channel: 2, armed: false };
const strip = stripFrom(vox, [vox, kick, verb]);
check("strook: namen naast de id's", [strip.inserts[0].sidechainName, strip.sends[0].toName], ["Kick", "Reverb"]);
check("strook: fader, pan, fase", [strip.volumeDb, strip.pan, strip.phase], [-3, 0.25, true]);

// Op een ander spoor in hetzelfde project: nieuwe id's (n1, n2 voor de effecten, n3 voor de send), sleutel en send op id.
let n = 0;
const id = () => `n${++n}`;
const gtr: TrackSpec = { id: "gtr", name: "Guitar", channel: 3, armed: false, volumeDb: 2, inserts: [{ id: "old", type: "delay", params: {} }], automation: { pan: [{ at: 0, v: 0 }], "fx:old:time": [{ at: 0, v: 100 }] } };
const out = applyStrip(gtr, strip, [vox, kick, verb, gtr], id);
check("zelfde project: effecten", out.inserts?.map((e) => [e.id, e.type, e.sidechain?.from ?? null]), [["n1", "comp", "kick"], ["n2", "eq", null]]);
check("zelfde project: geen sidechainName in het project", "sidechainName" in (out.inserts?.[0] ?? {}), false);
check("zelfde project: send", out.sends, [{ id: "n3", to: "verb", db: -6, pre: true }]);
check("fader, pan, fase", [out.volumeDb, out.pan, out.phase], [-3, 0.25, true]);
check("lijnen van de oude inserts weg, pan blijft", out.automation, { pan: [{ at: 0, v: 0 }] });
check("naam en id van het spoor blijven", [out.id, out.name], ["gtr", "Guitar"]);

// Een ander project: Reverb heet daar zo maar met een ander id, Kick bestaat niet. De send vindt Reverb op naam,
// de sidechain valt weg.
n = 0;
const verb2: TrackSpec = { id: "r9", name: "Reverb", channel: 0, armed: false };
const other = applyStrip({ id: "t", name: "Lead", channel: 0, armed: false }, strip, [verb2], id);
check("ander project: send op naam", other.sends, [{ id: "n3", to: "r9", db: -6, pre: true }]);
check("ander project: sidechain weg", other.inserts?.[0] && "sidechain" in other.inserts[0], false);
// Zonder Reverb ook geen send: dan geen lege lijst in het spoor.
check("geen doel: geen sends", "sends" in applyStrip({ id: "t", name: "Lead", channel: 0, armed: false }, strip, [], id), false);
// Een send naar zichzelf telt niet: een spoor dat Reverb heet krijgt de strook met een send naar Reverb niet naar zichzelf.
check("niet naar zichzelf", "sends" in applyStrip(verb2, strip, [verb2], id), false);
// Strook zonder fase haalt de fase weg.
check("fase uit", "phase" in applyStrip(vox, { ...strip, phase: undefined }, [vox], id), false);

// Opschonen: onbekende effectsoort weg, getallen binnen bereik.
check("opschonen", cleanStrip({ inserts: [{ id: "a", type: "bestaatniet", params: {} }, { id: "b", type: "eq", params: {} }], sends: [{ id: "s", to: "x", db: 99, pan: -5 }, { to: "y" }], volumeDb: -500, pan: 3 }),
  { inserts: [{ id: "b", type: "eq", params: {} }], sends: [{ id: "s", to: "x", db: 12, pan: -1 }], volumeDb: -144, pan: 1 });
check("lege naam valt weg", cleanStrips([{ id: "p", name: "  ", strip }]).length, 0);

// Samenvoegen met de effectpresets: zelfde weggegooide lijst.
const a = cleanPresetSync({ own: [], strips: [{ id: "p1", name: "Vox", strip }, { id: "p2", name: "Gtr", strip }], deleted: [] });
const b = cleanPresetSync({ own: [], strips: [{ id: "p3", name: "Bass", strip }], deleted: ["p2"] });
check("samenvoegen", mergePresets(a, b).strips?.map((p) => p.id), ["p1", "p3"]);
check("zonder strook-presets geen veld", "strips" in cleanPresetSync({ own: [], deleted: [] }), false);

console.log(failures ? `${failures} FOUT` : "Strook-presets: alle controles kloppen.");
process.exit(failures ? 1 : 0);
