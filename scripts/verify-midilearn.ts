// Controles voor MIDI learn (src/lib/midiLearn.ts, midiParams.ts) en de bedieningspanelen
// (src/lib/surface.ts). Draait in `pnpm verify:theory` (geïmporteerd door verify-theory.ts).
// De verwachte waarden zijn met de hand uitgeschreven uit de MIDI-norm en de protocollen.

import { applyEvent, Decoder, freshPickup, guessMode, learnSource, pickupAllows, relDelta, sourceLabel, swallowList, targetLabel, type MidiBinding } from "../src/lib/midiLearn";
import { normOf, valueOf } from "../src/lib/midiParams";
import { huiIn, huiOut, huiState, mcuIn, mcuOut, shortName, type SurfaceView } from "../src/lib/surface";
import { EFFECTS } from "../src/lib/effects";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

// ---------------------------------------------------------------- decoderen
{
  const d = new Decoder();
  check("CC 7-bit", d.feed("A", [0xb0, 7, 100]), [{ kind: "value", port: "A", src: { kind: "cc", ch: 0, cc: 7 }, raw: 100, bits: 7, t: 0 }]);
  // 14 bit: CC 1 (MSB 64) en CC 33 (LSB 1) geven 64*128+1 = 8193.
  d.feed("A", [0xb2, 1, 64]);
  const lsb = d.feed("A", [0xb2, 33, 1]);
  check("CC 14-bit: LSB maakt de waarde", lsb, [{ kind: "value", port: "A", src: { kind: "cc14", ch: 2, cc: 1 }, raw: 8193, bits: 14, t: 0 }]);
  // Nu weet de decoder dat CC 1 14 bit is: een nieuwe MSB geeft beide.
  const msb = d.feed("A", [0xb2, 1, 65]);
  check("CC 14-bit: MSB daarna geeft 7 en 14 bit", msb.map((e) => (e.kind === "value" ? [e.src.kind, e.raw] : null)), [["cc", 65], ["cc14", 65 * 128 + 1]]);
  // CC 40 zonder MSB 8 ervoor is gewoon een 7-bit CC.
  check("CC 40 zonder partner", d.feed("A", [0xb0, 40, 3]).map((e) => (e.kind === "value" ? e.src : null)), [{ kind: "cc", ch: 0, cc: 40 }]);
  // NRPN 300 = MSB 2, LSB 44 (2*128+44). Data 6 = 10, 38 = 5: 10*128+5 = 1285.
  check("NRPN kiezen geeft niets", [...d.feed("A", [0xb0, 99, 2]), ...d.feed("A", [0xb0, 98, 44])], []);
  check("NRPN data MSB", d.feed("A", [0xb0, 6, 10]).map((e) => (e.kind === "value" ? [e.src, e.raw] : null)), [[{ kind: "nrpn", ch: 0, param: 300 }, 1280]]);
  check("NRPN data LSB", d.feed("A", [0xb0, 38, 5]).map((e) => (e.kind === "value" ? e.raw : null)), [1285]);
  check("NRPN stap", d.feed("A", [0xb0, 97, 0]).map((e) => (e.kind === "step" ? e.delta : null)), [-1]);
  // RPN haalt de NRPN weg: CC 6 is daarna weer een gewone CC.
  d.feed("A", [0xb0, 101, 0]);
  check("na RPN is CC 6 gewoon", d.feed("A", [0xb0, 6, 1]).map((e) => (e.kind === "value" ? e.src.kind : null)), ["cc"]);
  // Pitch bend: midden is 0x2000 = 8192 (LSB 0, MSB 64).
  check("pitch bend", d.feed("A", [0xe3, 0, 64]).map((e) => (e.kind === "value" ? [e.src, e.raw] : null)), [[{ kind: "pb", ch: 3 }, 8192]]);
  check("noot", d.feed("A", [0x91, 60, 90]).map((e) => (e.kind === "note" ? [e.src, e.vel] : null)), [[{ kind: "note", ch: 1, note: 60 }, 90]]);
  check("note off", d.feed("A", [0x81, 60, 40]).map((e) => (e.kind === "note" ? e.vel : null)), [0]);
  check("MMC play", d.feed("A", [0xf0, 6, 2]), [{ kind: "mmc", port: "A", cmd: 2, t: 0 }]);
  check("klok start", d.feed("A", [0xfa]).map((e) => (e.kind === "transport" ? e.what : null)), ["start"]);
  check("label CC", sourceLabel({ kind: "cc", ch: 0, cc: 7 }), "CC 7");
  check("label CC14 kanaal 3", sourceLabel({ kind: "cc14", ch: 2, cc: 1 }), "CC 1/33 ·3");
  check("label noot (C3 = 60)", sourceLabel({ kind: "note", ch: 0, note: 60 }), "C3");
  check("leren: 14 bit wint", learnSource([...new Decoder().feed("B", [0xb0, 0, 1]), { kind: "value", port: "B", src: { kind: "cc14", ch: 0, cc: 0 }, raw: 129, bits: 14, t: 0 }])?.src, { kind: "cc14", ch: 0, cc: 0 });
  check("leren: noot los telt niet", learnSource(new Decoder().feed("B", [0x80, 60, 0])), null);
}

// ---------------------------------------------------------------- relatief
check("two's complement", [1, 3, 127, 125].map((v) => relDelta(v, "rel2")), [1, 3, -1, -3]);
check("binary offset", [65, 67, 63, 61].map((v) => relDelta(v, "relBin")), [1, 3, -1, -3]);
check("sign magnitude", [1, 3, 65, 67].map((v) => relDelta(v, "relSign")), [1, 3, -1, -3]);
check("raden: fader", guessMode([10, 11, 12, 14, 15]), "abs");
check("raden: fader omlaag", guessMode([90, 88, 85, 80]), "abs");
check("raden: two's complement", guessMode([1, 1, 1, 127, 127]), "rel2");
check("raden: alleen rechtsom is two's complement", guessMode([1, 1, 2, 1]), "rel2");
check("raden: binary offset", guessMode([65, 65, 66, 63, 63]), "relBin");
check("raden: sign magnitude", guessMode([1, 1, 65, 65]), "relSign");
check("raden: een waarde is absoluut", guessMode([64]), "abs");

// ---------------------------------------------------------------- pickup
{
  const p = freshPickup();
  // Parameter op 0,5; fader komt van 0,1 omhoog: pas over bij het passeren.
  check("pickup: ver weg", pickupAllows(p, 0.1, 0.5), false);
  check("pickup: nog onder", pickupAllows(p, 0.4, 0.5), false);
  check("pickup: erlangs", pickupAllows(p, 0.6, 0.5), true);
  check("pickup: blijft", pickupAllows(p, 0.2, 0.6), true);
  // Iets anders zet de parameter op 0,9: opnieuw oppakken.
  check("pickup: kwijt na wijziging elders", pickupAllows(p, 0.25, 0.9), false);
  check("pickup: dichtbij is genoeg", pickupAllows(p, 0.89, 0.9), true);
}

// ---------------------------------------------------------------- toepassen
{
  const st = () => ({ pickup: freshPickup(), down: false, toggled: false });
  const play: MidiBinding = { id: "1", port: "A", src: { kind: "cc", ch: 0, cc: 20 }, mode: "abs", target: { type: "cmd", cmd: "play" } };
  const s = st();
  const ev = (v: number) => ({ kind: "value" as const, port: "A", src: { kind: "cc" as const, ch: 0, cc: 20 }, raw: v, bits: 7 as const, t: 0 });
  check("CC-knop: indrukken", applyEvent(play, ev(127), s, () => null), { kind: "cmd", cmd: "play" });
  check("CC-knop: vasthouden doet niets", applyEvent(play, ev(127), s, () => null), null);
  check("CC-knop: loslaten doet niets", applyEvent(play, ev(0), s, () => null), null);
  check("CC-knop: opnieuw", applyEvent(play, ev(127), s, () => null), { kind: "cmd", cmd: "play" });
  check("andere poort telt niet", applyEvent(play, { ...ev(127), port: "B" }, st(), () => null), null);
  check("poort * telt overal", applyEvent({ ...play, port: "*" }, { ...ev(127), port: "B" }, st(), () => null), { kind: "cmd", cmd: "play" });
  const vol: MidiBinding = { id: "2", port: "A", src: { kind: "cc", ch: 0, cc: 20 }, mode: "abs", target: { type: "param", param: { scope: "sel", key: "volume" } } };
  check("fader zonder pickup-doel", applyEvent(vol, ev(127), st(), () => null), { kind: "set", param: { scope: "sel", key: "volume" }, norm: 1 });
  check("fader met pickup: nog niet", applyEvent(vol, ev(0), st(), () => 0.7), null);
  check("relatief: stapje", applyEvent({ ...vol, mode: "rel2" }, ev(126), st(), () => 0.5), { kind: "nudge", param: { scope: "sel", key: "volume" }, delta: -2 / 200 });
  check("label", targetLabel({ type: "param", param: { scope: "pos", pos: 2, key: "volume" } }), "T3 Vol");
  check("label fx", targetLabel({ type: "param", param: { scope: "sel", key: "fx", slot: 0, param: "gain" } }), "Sel FX 1 gain");
  check(
    "inslikken: cc14 is twee CC's",
    swallowList([{ ...vol, src: { kind: "cc14", ch: 1, cc: 3 } }], () => 4),
    [{ port: 4, kind: "cc", channel: 1, number: 3 }, { port: 4, kind: "cc", channel: 1, number: 35 }],
  );
}

// ---------------------------------------------------------------- parameters
check("volume 0 dB heen en terug", +valueOf("volume", normOf("volume", 0)).toFixed(6), 0);
check("pan midden", valueOf("pan", 64 / 127), 0);
check("pan links", valueOf("pan", 0), -1);
check("tempo", [valueOf("tempo", 0), valueOf("tempo", 1), normOf("tempo", 160)], [20, 300, 0.5]);
{
  const freq = EFFECTS.eq.find((p) => p.unit === "Hz")!;
  // Logaritmisch: het midden is het meetkundig gemiddelde van min en max.
  const mid = Math.sqrt(freq.min * freq.max);
  check("frequentie: midden is meetkundig", Math.abs(valueOf("fx", 0.5, freq) - mid) <= (freq.step || 1), true);
  check("frequentie: heen en terug", Math.abs(normOf("fx", valueOf("fx", 0.25, freq), freq) - 0.25) < 0.01, true);
}

// ---------------------------------------------------------------- Mackie Control
check("MCU fader 1 bovenaan", mcuIn([0xe0, 0x7f, 0x7f]), { kind: "fader", strip: 0, norm: 1 });
check("MCU master", mcuIn([0xe8, 0, 0x40]), { kind: "fader", strip: 8, norm: 8192 / 16383 });
check("MCU touch 3", mcuIn([0x90, 0x6a, 0x7f]), { kind: "touch", strip: 2, on: true });
check("MCU V-pot 2 linksom 3", mcuIn([0xb0, 0x11, 0x43]), { kind: "vpot", strip: 1, delta: -3 });
check("MCU V-pot rechtsom", mcuIn([0xb0, 0x10, 0x01]), { kind: "vpot", strip: 0, delta: 1 });
check("MCU jog", mcuIn([0xb0, 0x3c, 0x41]), { kind: "jog", delta: -1 });
check("MCU mute 5", mcuIn([0x90, 0x14, 0x7f]), { kind: "strip", strip: 4, key: "mute", down: true });
check("MCU select 8 los", mcuIn([0x90, 0x1f, 0x00]), { kind: "strip", strip: 7, key: "select", down: false });
check("MCU play", mcuIn([0x90, 0x5e, 0x7f]), { kind: "transport", key: "play", down: true });
check("MCU bank rechts", mcuIn([0x90, 0x2f, 0x7f]), { kind: "bank", delta: 8 });
check("MCU kanaal links", mcuIn([0x90, 0x30, 0x7f]), { kind: "bank", delta: -1 });
check("korte naam", [shortName("Guitar"), shortName("Lead Vocals"), shortName("Background")], ["Guitar", "LdVcls", "Bckgrnd"]);
{
  const strip = (name: string, fader: number) => ({ name, fader, vpot: 0, rec: false, solo: false, mute: false, select: false });
  const v: SurfaceView = { strips: [strip("Kick", 1), strip("Snare", 0)], master: 0.5, playing: false, recording: false, loop: false, click: true, time: "  1 1 1000", assign: "pan" };
  const all = mcuOut(null, v, new Set());
  check("MCU uit: fader 1 bovenaan", all.find((m) => m[0] === 0xe0), [0xe0, 0x7f, 0x7f]);
  check("MCU uit: lege strook 3 onderaan", all.find((m) => m[0] === 0xe2), [0xe2, 0, 0]);
  const lcd = all.find((m) => m[0] === 0xf0 && m[6] === 0)!;
  check("MCU uit: display", String.fromCharCode(...lcd.slice(7, 21)), "Kick   Snare  ");
  check("MCU uit: click aan", all.some((m) => m[0] === 0x90 && m[1] === 0x59 && m[2] === 0x7f), true);
  // Alleen wat veranderde: mute op strook 2, en fader 1 vastgehouden krijgt geen stand.
  const next: SurfaceView = { ...v, strips: [strip("Kick", 0.3), { ...strip("Snare", 0), mute: true }] };
  check("MCU verschil", mcuOut(v, next, new Set([0])), [[0x90, 0x11, 0x7f]]);
  check("MCU tijd", mcuOut(v, { ...v, time: "  2 1 1000" }, new Set()), [[0xb0, 0x40 + 7, 0x32]]);
}

// ---------------------------------------------------------------- HUI
{
  const st = huiState();
  check("HUI ping-antwoord", huiIn(st, [0x90, 0, 0x7f]), { kind: "ping" });
  check("HUI fader hoog deel geeft nog niets", huiIn(st, [0xb0, 0x02, 0x7f]), null);
  check("HUI fader 3 bovenaan", huiIn(st, [0xb0, 0x22, 0x7f]), { kind: "fader", strip: 2, norm: 1 });
  huiIn(st, [0xb0, 0x0f, 0x04]);
  check("HUI zone 4 poort 2 mute", huiIn(st, [0xb0, 0x2f, 0x42]), { kind: "strip", strip: 4, key: "mute", down: true });
  check("HUI touch los", huiIn(st, [0xb0, 0x2f, 0x00]), { kind: "touch", strip: 4, on: false });
  huiIn(st, [0xb0, 0x0f, 0x0e]);
  check("HUI play", huiIn(st, [0xb0, 0x2f, 0x44]), { kind: "transport", key: "play", down: true });
  check("HUI V-pot", huiIn(st, [0xb0, 0x41, 0x42]), { kind: "vpot", strip: 1, delta: 2 });
  const v: SurfaceView = { strips: [{ name: "Vox", fader: 1, vpot: 0, rec: false, solo: false, mute: true, select: false }], master: 0, playing: true, recording: false, loop: false, click: false, time: "", assign: "pan" };
  const out = huiOut(null, v, new Set());
  check("HUI fader 1 uit", out.slice(0, 2), [[0xb0, 0, 0x7f], [0xb0, 0x20, 0x7f]]);
  check("HUI mute-lampje", out.some((m, i) => m[1] === 0x0c && m[2] === 0 && out[i + 1]?.[2] === 0x42), true);
  check("HUI naam", out.find((m) => m[0] === 0xf0 && m[7] === 0)?.slice(8, 12), [86, 111, 120, 32]);
}

if (failures > 0) {
  console.log(`\n${failures} MIDI-controle(s) mislukt.`);
  process.exit(1);
}
console.log("Alle MIDI-controles kloppen.");
