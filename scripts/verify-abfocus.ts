// Controles voor A/B per insert (src/lib/abCompare.ts) en de automation-stand
// (src/lib/autoFocus.ts). Draait in `pnpm verify:theory`. Verwachte waarden met de hand.

import { abCopy, abDiffers, abInstrument, abSelect, abSide, abSwitch } from "../src/lib/abCompare";
import { focusLanes, focusOf, keyFor } from "../src/lib/autoFocus";
import type { Effect } from "../src/lib/effects";
import type { Instrument } from "../src/lib/midi";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// ---------------------------------------------------------------- A/B
const eq: Effect = { id: "e1", type: "eq", params: { low: 6 } };
check("zonder ab: A", abSide(eq), "a");
const b1 = abSwitch(eq);
check("naar B: kopie van A", b1.params, { low: 6 });
check("naar B: B klinkt, A bewaard", b1.ab, { on: "b", other: { params: { low: 6 } } });
const b2 = { ...b1, params: { low: -9 } };
check("B verschilt", abDiffers(b2), true);
const a2 = abSwitch(b2);
check("terug naar A", [a2.params, a2.ab], [{ low: 6 }, { on: "a", other: { params: { low: -9 } } }]);
check("weer naar B", abSwitch(a2).params, { low: -9 });
check("select A op A doet niets", abSelect(a2, "a"), a2);
check("select B", abSelect(a2, "b").params, { low: -9 });
const c = abCopy(a2);
check("kopiëren A naar B", [c.params, c.ab], [{ low: 6 }, { on: "a", other: { params: { low: 6 } } }]);
check("na kopiëren gelijk", abDiffers(c), false);
check("origineel onaangeroerd", eq, { id: "e1", type: "eq", params: { low: 6 } });
// Een plug-in: de toestand gaat mee.
const pl: Effect = { id: "p1", type: "plugin", params: {}, state: "QQ==" };
const pb = { ...abSwitch(pl), state: "Qg==" };
check("plug-in naar B: toestand van A bewaard", pb.ab, { on: "b", other: { params: {}, state: "QQ==" } });
const pa = abSwitch(pb);
check("plug-in terug naar A", [pa.state, pa.ab?.other.state], ["QQ==", "Qg=="]);
check("toestand verschilt", abDiffers(pa), true);
// Een plug-in zonder toestand in A: in A geen state.
const pn: Effect = { id: "p2", type: "plugin", params: {} };
const pnb = { ...abSwitch(pn), state: "Qg==" };
check("A zonder toestand blijft zonder", "state" in abSwitch(pnb), false);

// A/B op een instrument-plug-in (MIDI-lijst 2, punt 6): alleen de toestand, geen params erbij.
const inst: Extract<Instrument, { type: "plugin" }> = { type: "plugin", plugin: { format: "clap", path: "/s.clap", id: "s", name: "Surge" }, state: "QQ==" };
const ib = { ...abInstrument(inst, "switch"), state: "Qg==" };
check("instrument naar B: A bewaard, geen params", [ib.ab, "params" in ib], [{ on: "b", other: { params: {}, state: "QQ==" } }, false]);
const ia = abInstrument(ib, "switch");
check("instrument terug naar A", [ia.state, ia.ab?.other.state, abSide(ia)], ["QQ==", "Qg==", "a"]);
check("instrument kopiëren A naar B", abInstrument(ia, "copy").ab, { on: "a", other: { params: {}, state: "QQ==" } });
check("instrument select B", abInstrument(ia, "b").state, "Qg==");
check("plug-in blijft dezelfde", abInstrument(ia, "b").plugin, inst.plugin);

// ---------------------------------------------------------------- automation-stand
const comp = (id: string): Effect => ({ id, type: "comp", params: {} });
const owners = {
  t1: { inserts: [eq, comp("c1"), comp("c2")], sends: [{ id: "s1", to: "aux" }], pan: true },
  t2: { inserts: [comp("c3")], sends: [{ id: "s9", to: "aux" }], pan: true },
  t3: { inserts: [], sends: [], pan: true },
  __master: { inserts: [comp("cm")], sends: [], pan: false },
};
check("volume", focusOf("volume", owners.t1), { kind: "volume" });
check("pan", focusOf("pan", owners.t1), { kind: "pan" });
check("send naar aux", focusOf("send:s1", owners.t1), { kind: "send", to: "aux" });
check("tweede compressor", focusOf("fx:c2:ratio", owners.t1), { kind: "fx", type: "comp", nth: 1, param: "ratio" });
check("onbekend effect", focusOf("fx:zz:ratio", owners.t1), null);
check("onbekende send", focusOf("send:zz", owners.t1), null);
check("volume overal", focusLanes({ kind: "volume" }, owners), { t1: "volume", t2: "volume", t3: "volume", __master: "volume" });
check("pan niet op de master", focusLanes({ kind: "pan" }, owners), { t1: "pan", t2: "pan", t3: "pan" });
check("send naar dezelfde aux", focusLanes({ kind: "send", to: "aux" }, owners), { t1: "send:s1", t2: "send:s9" });
check("eerste compressor op elk spoor", focusLanes({ kind: "fx", type: "comp", nth: 0, param: "threshold" }, owners), { t1: "fx:c1:threshold", t2: "fx:c3:threshold", __master: "fx:cm:threshold" });
check("tweede compressor alleen waar die is", focusLanes({ kind: "fx", type: "comp", nth: 1, param: "ratio" }, owners), { t1: "fx:c2:ratio" });
check("keyFor eq op t2: geen", keyFor({ kind: "fx", type: "eq", nth: 0, param: "low" }, owners.t2), null);

if (failures) {
  console.log(`\n${failures} controle(s) A/B en automation-stand mislukt`);
  process.exit(1);
}
console.log("A/B en automation-stand: alles klopt");
