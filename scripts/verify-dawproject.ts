// Controles voor DAWproject (src/lib/dawproject.ts). Draait in `pnpm verify:theory`.
// 1. Rondgang: een project met alles erop exporteren en weer inlezen; sporen, groepen, regions,
//    noten, automation, sends, effecten, plug-in-toestand, tempo en maatsoort moeten terugkomen.
// 2. Een .dawproject met de hand geschreven volgens Project.xsd, in de vorm die Bitwigs eigen
//    voorbeelden (DawProjectTest.java) hebben: lineair volume, genormaliseerde pan, warps, een
//    generieke compressor, een VST3 met .vstpreset, vasthoudende automation en markers.
// De verwachte waarden zijn met de hand uitgeschreven.

import { omv3ToVstpreset, parseXml, readDawproject, vstpresetToOmv3, wavInfo, writeDawproject } from "../src/lib/dawproject";
import { encodeWav } from "../src/lib/wav";
import { zipStore } from "../src/lib/zip";
import { unzipSync } from "fflate";
import { writeFileSync } from "node:fs";
import type { SongData, TrackSpec } from "../src/lib/song";
import type { Take } from "../src/db/schema";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
function near(name: string, actual: number | undefined, expected: number, tol = 1e-6) {
  if (actual === undefined || !(Math.abs(actual - expected) <= tol)) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${expected}\n      gekregen: ${actual}`);
  }
}

// Een wav van `sec` seconden, mono of stereo, 48 kHz.
function wav(sec: number, ch: number): Uint8Array {
  const n = Math.round(sec * 48000);
  const data = Array.from({ length: ch }, () => new Float32Array(n).map((_, i) => Math.sin(i / 20) * 0.5));
  return encodeWav({ numberOfChannels: ch, sampleRate: 48000, length: n, getChannelData: (c) => data[c] }, 16, false);
}

// ---------------------------------------------------------------- losse stukken

{
  const x = parseXml(`<?xml version="1.0"?><!-- c --><A b="1 &amp; 2" c='x>y'><B/><C d="&#65;&#x42;"></C>tekst</A>`);
  check("xml: naam", x.tag, "A");
  check("xml: attributen", x.a, { b: "1 & 2", c: "x>y" });
  check("xml: kinderen", x.c.map((c) => c.tag), ["B", "C"]);
  check("xml: tekenreferenties", x.c[1].a.d, "AB");
}
{
  const w = wav(0.5, 2);
  check("wavInfo", wavInfo(w), { channels: 2, sampleRate: 48000, seconds: 0.5 });
}
{
  // OMV3: "OMV3", lengte 3, "abc", lengte 2, "de".
  const omv3 = new Uint8Array([79, 77, 86, 51, 3, 0, 0, 0, 97, 98, 99, 2, 0, 0, 0, 100, 101]);
  const preset = omv3ToVstpreset(omv3, "0123456789abcdef0123456789ABCDEF")!;
  // 48 kop + 3 + 2 data + 8 lijstkop + 2 x 20.
  check("vstpreset: lengte", preset.length, 48 + 5 + 8 + 40);
  check("vstpreset: kop", String.fromCharCode(...preset.subarray(0, 4)), "VST3");
  check("vstpreset: klasse", String.fromCharCode(...preset.subarray(8, 40)), "0123456789ABCDEF0123456789ABCDEF");
  check("vstpreset: lijst op 53", String.fromCharCode(...preset.subarray(53, 57)), "List");
  check("vstpreset: terug", [...vstpresetToOmv3(preset)!], [...omv3]);
}

// ---------------------------------------------------------------- rondgang

const T = (id: string, name: string, trackId: string, sec: number): Take => ({
  id, songId: "s", name, storage: "folder", file: "", mime: "audio/wav", durationMs: sec * 1000, offsetMs: 0, startBar: 0, barCount: 0, bpm: 120, lap: 0, trackId, createdAt: new Date(0),
});
const takes = [T("t1", "Gitaar 1", "gtr", 6), T("t2", "Zang 1", "vox", 4), T("t3", "Loop", "gtr", 2)];
const audio = new Map([
  ["t1", { bytes: wav(6, 1), mime: "audio/wav" }],
  ["t2", { bytes: wav(4, 2), mime: "audio/wav" }],
  ["t3", { bytes: wav(2, 1), mime: "audio/wav" }],
]);
// Een EQ met acht banden, met de hand: elke soort een keer, band 8 uit.
const EQ_GTR: Record<string, number> = {
  b1on: 1, b1type: 3, b1freq: 80, b1gain: 0, b1q: 0.9, b1slope: 36,
  b2on: 1, b2type: 1, b2freq: 120, b2gain: 3, b2q: 1, b2slope: 12,
  b3on: 1, b3type: 0, b3freq: 800, b3gain: -2, b3q: 0.9, b3slope: 12,
  b4on: 1, b4type: 5, b4freq: 2000, b4gain: 0, b4q: 6, b4slope: 12,
  b5on: 1, b5type: 2, b5freq: 8000, b5gain: 1.5, b5q: 1, b5slope: 12,
  b6on: 1, b6type: 4, b6freq: 15000, b6gain: 0, b6q: 0.7071, b6slope: 48,
  b7on: 0, b7type: 0, b7freq: 6000, b7gain: 0, b7q: 1, b7slope: 12,
  b8on: 0, b8type: 4, b8freq: 18000, b8gain: 0, b8q: 0.7071, b8slope: 24,
  out: -1,
};
const clapState = Buffer.from("clap-toestand").toString("base64");
const omv3 = Buffer.from(new Uint8Array([79, 77, 86, 51, 2, 0, 0, 0, 1, 2, 0, 0, 0, 0])).toString("base64");
const tracks: TrackSpec[] = [
  { id: "grp", name: "Band", channel: 0, armed: false, kind: "group", color: "#2fbf71", volumeDb: -2 },
  {
    id: "gtr", name: "Gitaar", channel: 0, armed: false, group: "grp", volumeDb: -6, pan: -0.5, color: "#aa3344",
    inserts: [
      { id: "e-eq", type: "eq", params: EQ_GTR },
      { id: "e-cl", type: "plugin", params: {}, plugin: { format: "clap", path: "/x/Surge.clap", id: "org.surge-synth-team.surge-xt-fx", name: "Surge XT Effects", vendor: "Surge" }, state: clapState, bypass: true },
    ],
    sends: [{ id: "s1", to: "verb", db: -12, pan: 0.25 }, { id: "s2", to: "verb", pre: true, off: true }],
    automation: { volume: [{ at: 0, v: -6 }, { at: 2, v: -12 }], pan: [{ at: 1, v: 0.5 }], "send:s1": [{ at: 0, v: -20 }, { at: 4, v: -3 }], "fx:e-eq:b2gain": [{ at: 0, v: 0 }, { at: 3, v: 6 }] },
  },
  { id: "vox", name: "Zang", channel: 0, armed: false, stereo: true, group: "grp", inserts: [{ id: "e-v3", type: "plugin", params: {}, plugin: { format: "vst3", path: "/x/Pro-Q.vst3", id: "72C4DB717A4D459AB97E51745D84B39D", name: "Pro-Q 3", vendor: "FabFilter" }, state: omv3 }] },
  { id: "verb", name: "Galm", channel: 0, armed: false, inserts: [{ id: "e-rv", type: "reverb", params: { size: 3.1, predelay: 12, tone: 7000, mix: 100, dry: 0 } }] },
  { id: "keys", name: "Keys", channel: 0, armed: false, instrument: { type: "synth", preset: "pad" }, inserts: [{ id: "e-co", type: "comp", params: { threshold: -20, ratio: 3, attack: 5, release: 150, makeup: 2 } }] },
];
const song: SongData = {
  key: { tonic: "A", mode: "minor" },
  bpm: 120,
  tempos: [{ bar: 4, bpm: 140, ramp: true }, { bar: 6, bpm: 100 }],
  meters: [{ bar: 5, num: 3, den: 4 }],
  sampleRate: 48000,
  sections: [{ id: "a", name: "Intro", bars: Array.from({ length: 4 }, () => ({ chord: "" })) }, { id: "b", name: "Verse", bars: Array.from({ length: 4 }, () => ({ chord: "" })) }],
  // Markers los van de delen: nummer 7 op 2,5 met een eigen kleur, nummer 1 op 5 met de kleur van zijn nummer.
  markers: [{ id: "m1", num: 7, at: 2.5, name: "Gitaar in", color: "#4fd3b5" }, { id: "m2", num: 1, at: 5, name: "Brug" }],
  tracks,
  regions: {
    gtr: [
      { id: "r1", takeId: "t1", start: 0, offset: 0.5, length: 3, fadeIn: 0.1, fadeOut: 0.25, gainDb: -3 },
      { id: "r2", takeId: "t3", start: 2, offset: 0, length: 2, fadeIn: 0, fadeOut: 0, elastic: { bpm: 100 } },
    ],
    vox: [{ id: "r3", takeId: "t2", start: 1.5, offset: 0, length: 4, fadeIn: 0.05, fadeOut: 0.05, color: "#e05a4f", mute: true, locked: true }],
  },
  midiClips: {
    keys: [{ id: "m1", start: 1, bars: 2, offset: 0.5, notes: [{ id: "n1", pitch: 60, start: 2, length: 1, vel: 100 }, { id: "n2", pitch: 64, start: 3.5, length: 0.5, vel: 64 }] }],
  },
  mix: { masterDb: -1.5, masterInserts: [{ id: "e-li", type: "limiter", params: { ceiling: -0.3, gain: 4 } }], masterAutomation: { volume: [{ at: 0, v: 0 }, { at: 8, v: -60 }] } },
  studio: { mute: { verb: true }, solo: { vox: true } } as SongData["studio"],
};

const out = writeDawproject({ title: "Rondgang & co", data: song, takes, audio, appVersion: "0.70.0" });
// Voor de test in de browser (.qa-out/site/dawproject.mjs): het bestand van de rondgang wegschrijven.
if (process.env.DAWP_OUT) writeFileSync(process.env.DAWP_OUT, out.bytes);
const zipped = unzipSync(out.bytes);
check("zip: bestanden", Object.keys(zipped).filter((n) => !n.startsWith("plugins/")).sort(), ["audio/Gitaar 1.wav", "audio/Loop.wav", "audio/Zang 1.wav", "metadata.xml", "project.xml"]);
check("zip: plug-in-toestand", Object.keys(zipped).filter((n) => /\.(clap-preset|vstpreset)$/.test(n)).sort(), ["plugins/e-cl.clap-preset", "plugins/e-v3.vstpreset"]);
check("export: notities", out.notes.sort(), ["Region lock not kept", "Reverb kept as a note for other DAWs"]);

let n = 0;
const back = readDawproject(out.bytes, { newId: () => `id${++n}`, findPlugin: (fmt, id) => (id === "org.surge-synth-team.surge-xt-fx" ? "/y/Surge.clap" : null) });
const d = back.data;
const byName = (name: string) => d.tracks!.find((t) => t.name === name)!;
check("import: titel", back.title, "Rondgang & co");
check("import: sporen", back.report.tracks, ["Band", "Gitaar", "Zang", "Galm", "Keys"]);
check("import: niets overgeslagen", back.report.skipped, []);
check("import: geen ontbrekend geluid", back.report.missing, []);
check("import: plug-in niet op deze computer", back.report.plugins, ["Pro-Q 3 (VST3)"]);
check("import: van", back.report.from, "OhMyDAW 0.70.0");
check("groep", byName("Band").kind, "group");
check("leden van de groep", [byName("Gitaar").group, byName("Zang").group], [byName("Band").id, byName("Band").id]);
check("geen groep voor Galm", byName("Galm").group, undefined);
near("fader Gitaar", byName("Gitaar").volumeDb, -6);
near("pan Gitaar", byName("Gitaar").pan, -0.5);
near("fader Band", byName("Band").volumeDb, -2);
check("kleur", byName("Gitaar").color, "#aa3344");
check("stereo", byName("Zang").stereo, true);
check("mute en solo", [d.studio?.mute, d.studio?.solo], [{ [byName("Galm").id]: true }, { [byName("Zang").id]: true }]);
check("tempo", [d.bpm, d.tempos], [120, [{ bar: 4, bpm: 140, ramp: true }, { bar: 6, bpm: 100 }]]);
check("maatsoort", d.meters, [{ bar: 5, num: 3, den: 4 }]);
check("delen", d.sections.map((s) => [s.name, s.bars.length]), [["Intro", 4], ["Verse", 4]]);
// Terug met nummer, plek, naam en kleur; nummer 1 krijgt de kleur van zijn nummer nu als eigen kleur (#e0629a, de eerste van het palet).
check("markers", d.markers?.map((m) => [m.num, m.at, m.name, m.color]), [[7, 2.5, "Gitaar in", "#4fd3b5"], [1, 5, "Brug", "#e0629a"]]);
check("samplerate", d.sampleRate, 48000);

// Regions: zelfde plek, offset, lengte, fades, gain en elastisch tempo.
const gtr = d.regions![byName("Gitaar").id];
check("regions Gitaar", gtr.length, 2);
const takeName = (id: string) => back.takes.find((t) => t.take.id === id)!.take.name;
check("take van r1", takeName(gtr[0].takeId), "Gitaar 1");
near("r1 start", gtr[0].start, 0);
near("r1 offset", gtr[0].offset, 0.5);
near("r1 lengte", gtr[0].length, 3);
near("r1 fade in", gtr[0].fadeIn, 0.1);
near("r1 fade uit", gtr[0].fadeOut, 0.25);
near("r1 gain", gtr[0].gainDb, -3);
near("r2 start", gtr[1].start, 2);
near("r2 lengte", gtr[1].length, 2);
check("r2 elastisch", gtr[1].elastic, { bpm: 100 });
const vox = d.regions![byName("Zang").id][0];
near("r3 start", vox.start, 1.5);
near("r3 lengte", vox.length, 4);
// Kleur en dempen gaan mee (Clip color en enable="false"); vergrendelen kent DAWproject niet.
check("r3 kleur, gedempt, niet vergrendeld", [vox.color, vox.mute, vox.locked], ["#e05a4f", true, undefined]);
check("r1 zonder kleur en niet gedempt", [gtr[0].color, gtr[0].mute], [undefined, undefined]);
check("takes: drie bestanden", back.takes.map((t) => [t.take.name, t.ext, t.take.mime, t.take.durationMs]), [
  ["Gitaar 1", "wav", "audio/wav", 6000],
  ["Loop", "wav", "audio/wav", 2000],
  ["Zang 1", "wav", "audio/wav", 4000],
]);
check("geluid ongeschonden", [...back.takes[0].bytes.subarray(0, 64)], [...audio.get("t1")!.bytes.subarray(0, 64)]);

// MIDI: blok op maat 1, twee maten, inhoud vanaf maat 0,5 (twee tellen); noten in tellen.
const mc = d.midiClips![byName("Keys").id];
check("midi: blok", mc.map((c) => [c.start, c.bars, c.offset]), [[1, 2, 0.5]]);
check("midi: noten", mc[0].notes.map((x) => [x.pitch, x.start, x.length, x.vel]), [[60, 2, 1, 100], [64, 3.5, 0.5, 64]]);
check("instrument", byName("Keys").instrument, { type: "synth", preset: "pad" });

// Sends.
const sends = byName("Gitaar").sends!;
check("sends: doel", sends.map((s) => s.to), [byName("Galm").id, byName("Galm").id]);
near("send 1 dB", sends[0].db, -12);
near("send 1 pan", sends[0].pan, 0.25);
check("send 2 pre en uit", [sends[1].pre, sends[1].off, sends[1].db], [true, true, undefined]);

// Effecten en plug-ins.
const gi = byName("Gitaar").inserts!;
check("inserts Gitaar", gi.map((e) => e.type), ["eq", "plugin"]);
check("eq precies terug", gi[0].params, EQ_GTR);
check("clap: toestand en pad", [gi[1].state, gi[1].plugin?.path, gi[1].plugin?.id, gi[1].bypass], [clapState, "/y/Surge.clap", "org.surge-synth-team.surge-xt-fx", true]);
const vi = byName("Zang").inserts![0];
check("vst3: toestand via .vstpreset terug", vi.state, omv3);
check("vst3: geen pad op deze computer", vi.plugin?.path, "");
check("galm precies terug", byName("Galm").inserts![0].params, { size: 3.1, predelay: 12, tone: 7000, mix: 100, dry: 0 });
check("compressor precies terug", byName("Keys").inserts![0].params, { threshold: -20, ratio: 3, attack: 5, release: 150, makeup: 2 });
check("master", [d.mix?.masterDb, d.mix?.masterInserts?.map((e) => [e.type, e.params])], [-1.5, [["limiter", { ceiling: -0.3, gain: 4 }]]]);

// Automation: zelfde punten (de sleutel van een effect krijgt het nieuwe effect-id).
const ga = byName("Gitaar").automation!;
const round = (p: { at: number; v: number }[]) => p.map((x) => [Math.round(x.at * 1e6) / 1e6, Math.round(x.v * 1e4) / 1e4]);
check("automation: volume", round(ga.volume), [[0, -6], [2, -12]]);
check("automation: pan", round(ga.pan), [[1, 0.5]]);
check("automation: send", round(ga[`send:${sends[0].id}`]), [[0, -20], [4, -3]]);
check("automation: eq laag", round(ga[`fx:${gi[0].id}:b2gain`]), [[0, 0], [3, 6]]);
check("automation: master", round(d.mix!.masterAutomation!.volume), [[0, 0], [8, -60]]);

// ---------------------------------------------------------------- met de hand, zoals Bitwig

// 155 bpm, 4/4. Audio: white-glasses (3,097 s) gewarpt over 8 tellen vanaf tel 0, met fades van een
// kwart tel; een tweede clip ruw in seconden op tel 8 met playStart 1. Noten-spoor met een clip op
// tel 4 van 4 tellen. Volume 0,5 lineair = -6,0206 dB, pan 0,75 genormaliseerd = 0,5.
const glasses = wav(3.097, 2);
const statePreset = omv3ToVstpreset(new Uint8Array([79, 77, 86, 51, 1, 0, 0, 0, 9, 0, 0, 0, 0]), "ABCDEF0123456789ABCDEF0123456789")!;
const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project version="1.0">
  <Application name="Bitwig Studio" version="5.0"/>
  <Transport>
    <Tempo unit="bpm" value="155.0" id="id0" name="Tempo"/>
    <TimeSignature numerator="4" denominator="4" id="id1"/>
  </Transport>
  <Structure>
    <Track contentType="audio" loaded="true" id="id2" name="Audio" color="#a2eabf">
      <Channel audioChannels="2" destination="id12" role="regular" solo="false" id="id3">
        <Devices>
          <Compressor deviceName="Compressor" deviceRole="audioFX" loaded="true" id="id4" name="Compressor">
            <Enabled value="true" id="id5" name="On/Off"/>
            <Attack unit="seconds" value="0.01" id="id6"/>
            <Ratio unit="linear" value="4.0" id="id7"/>
            <Release unit="seconds" value="0.2" id="id8"/>
            <Threshold unit="decibel" value="-24.0" id="id9"/>
          </Compressor>
          <Equalizer deviceName="EQ" deviceRole="audioFX" loaded="true" id="id100" name="EQ">
            <Band type="highPass" order="4" id="id101"><Freq unit="hertz" value="80" id="id102"/><Q unit="linear" value="0.707" id="id103"/></Band>
            <Band type="bell" id="id104"><Freq unit="hertz" value="1000" id="id105"/><Gain unit="decibel" value="-3" id="id106"/><Q unit="linear" value="2" id="id107"/><Enabled value="false" id="id108"/></Band>
            <Band type="allPass" id="id109"><Freq unit="hertz" value="500" id="id110"/></Band>
            <Band type="lowPass" order="2" id="id111"><Freq unit="hertz" value="12000" id="id112"/><Q unit="linear" value="0.707" id="id113"/></Band>
            <OutputGain unit="decibel" value="2" id="id114"/>
          </Equalizer>
        </Devices>
        <Mute value="false" id="id10" name="Mute"/>
        <Pan max="1.0" min="0.0" unit="normalized" value="0.75" id="id11" name="Pan"/>
        <Volume max="2.0" min="0.0" unit="linear" value="0.5" id="id13" name="Volume"/>
      </Channel>
    </Track>
    <Track contentType="notes" loaded="true" id="id20" name="Notes">
      <Channel audioChannels="2" destination="id12" role="regular" solo="true" id="id21">
        <Devices>
          <Vst3Plugin deviceID="ABCDEF0123456789ABCDEF0123456789" deviceName="Polysynth" deviceRole="instrument" deviceVendor="Someone" loaded="true" id="id22" name="Polysynth">
            <Enabled value="true" id="id23"/>
            <State path="plugins/poly.vstpreset"/>
          </Vst3Plugin>
          <Vst2Plugin deviceName="Old Delay" deviceRole="audioFX" loaded="true" id="id24" name="Old Delay"/>
        </Devices>
        <Mute value="true" id="id25" name="Mute"/>
        <Pan max="1.0" min="0.0" unit="normalized" value="0.5" id="id26" name="Pan"/>
        <Volume max="2.0" min="0.0" unit="linear" value="1.0" id="id27" name="Volume"/>
      </Channel>
    </Track>
    <Track contentType="audio notes" loaded="true" id="id30" name="Master">
      <Channel audioChannels="2" role="master" solo="false" id="id12">
        <Mute value="false" id="id31" name="Mute"/>
        <Pan max="1.0" min="0.0" unit="normalized" value="0.5" id="id32" name="Pan"/>
        <Volume max="2.0" min="0.0" unit="linear" value="1.0" id="id33" name="Volume"/>
      </Channel>
    </Track>
  </Structure>
  <Arrangement id="id40">
    <Lanes timeUnit="beats" id="id41">
      <Lanes track="id2" id="id42">
        <Clips id="id43">
          <Clip time="0.0" duration="8.0" contentTimeUnit="beats" playStart="0.0" fadeTimeUnit="beats" fadeInTime="0.25" fadeOutTime="0.25">
            <Warps contentTimeUnit="seconds" timeUnit="beats" id="id44">
              <Audio channels="2" duration="3.097" sampleRate="48000" algorithm="stretch" id="id45">
                <File path="samples/white-glasses.wav"/>
              </Audio>
              <Warp time="0.0" contentTime="0.0"/>
              <Warp time="8.0" contentTime="3.097"/>
            </Warps>
          </Clip>
          <Clip time="8.0" duration="4.0" contentTimeUnit="seconds" playStart="1.0" playStop="3.097">
            <Audio channels="2" duration="3.097" sampleRate="48000" id="id46">
              <File path="samples/white-glasses.wav"/>
            </Audio>
          </Clip>
          <Clip time="12.0" duration="4.0" contentTimeUnit="seconds" playStart="0.0" playStop="2.0">
            <Audio channels="2" duration="2.0" sampleRate="48000" id="id47">
              <File path="/Users/somebody/elsewhere.wav" external="true"/>
            </Audio>
          </Clip>
        </Clips>
        <Points unit="linear" id="id48">
          <Target parameter="id13"/>
          <RealPoint time="0.0" value="0.5" interpolation="hold"/>
          <RealPoint time="4.0" value="1.0" interpolation="linear"/>
          <RealPoint time="8.0" value="0.25" interpolation="linear"/>
        </Points>
      </Lanes>
      <Lanes track="id20" id="id50">
        <Clips id="id51">
          <Clip time="4.0" duration="4.0" contentTimeUnit="beats" playStart="0.0">
            <Notes id="id52">
              <Note time="0.0" duration="0.5" channel="0" key="57" vel="0.787402" rel="0.5"/>
              <Note time="1.0" duration="1.0" channel="0" key="60" vel="1.0" rel="0.5"/>
            </Notes>
          </Clip>
        </Clips>
        <Points unit="normalized" id="id53">
          <Target expression="channelController" channel="0" controller="1"/>
          <RealPoint time="0.0" value="0.0" interpolation="linear"/>
        </Points>
      </Lanes>
    </Lanes>
    <Markers id="id60">
      <Marker time="0.0" name="Verse"/>
      <Marker time="16.0" name="Chorus"/>
    </Markers>
  </Arrangement>
  <Scenes/>
</Project>`;
const meta = `<?xml version="1.0" encoding="UTF-8"?><MetaData><Title>White Glasses</Title><Artist>Bitwig</Artist></MetaData>`;
const enc = new TextEncoder();
const hand = zipStore([
  { name: "project.xml", data: enc.encode(xml) },
  { name: "metadata.xml", data: enc.encode(meta) },
  { name: "samples/white-glasses.wav", data: glasses },
  { name: "plugins/poly.vstpreset", data: statePreset },
]);
n = 0;
const h = readDawproject(hand, { newId: () => `h${++n}` });
const hd = h.data;
const hn = (name: string) => hd.tracks!.find((t) => t.name === name)!;
check("hand: titel", h.title, "White Glasses");
check("hand: van", h.report.from, "Bitwig Studio 5.0");
check("hand: sporen (master is de master)", h.report.tracks, ["Audio", "Notes"]);
check("hand: ontbrekend", h.report.missing, ["elsewhere.wav"]);
check("hand: overgeslagen", h.report.skipped.sort(), ['EQ band', 'channelController automation', 'effect "Old Delay"']);
check("hand: plug-in niet gevonden", h.report.plugins, ["Polysynth (VST3)"]);
check("hand: tempo", hd.bpm, 155);
near("hand: volume 0,5 lineair", hn("Audio").volumeDb, -6.020600, 1e-5);
near("hand: pan 0,75", hn("Audio").pan, 0.5);
check("hand: kleur", hn("Audio").color, "#a2eabf");
check("hand: geen groep (naar de master)", hn("Audio").group, undefined);
check("hand: mute en solo", [hd.studio?.mute?.[hn("Notes").id], hd.studio?.solo?.[hn("Notes").id]], [true, true]);
const comp = hn("Audio").inserts![0];
check("hand: generieke compressor", [comp.type, comp.params.threshold, comp.params.ratio, comp.params.attack, comp.params.release], ["comp", -24, 4, 10, 200]);
check("hand: instrument-plug-in", [hn("Notes").instrument?.type, (hn("Notes").instrument as { state?: string }).state], ["plugin", Buffer.from([79, 77, 86, 51, 1, 0, 0, 0, 9, 0, 0, 0, 0]).toString("base64")]);
// Generieke EQ: banden op volgorde in b1 tot b8, orde 4 is 24 dB, een uitgezette band uit, allPass valt weg.
const heq = hn("Audio").inserts![1];
const bandOf = (n: number) => ["on", "type", "freq", "gain", "q", "slope"].map((k) => heq.params[`b${n}${k}`]);
check("hand: generieke EQ", [heq.type, bandOf(1), bandOf(2), bandOf(3), heq.params.b4on, heq.params.b8on, heq.params.out], [
  "eq", [1, 3, 80, 0, 0.707, 24], [0, 0, 1000, -3, 2, 12], [1, 4, 12000, 0, 0.707, 12], 0, 0, 2,
]);
const hr = hd.regions![hn("Audio").id];
check("hand: twee regions (de externe ontbreekt)", hr.length, 2);
// Gewarpt: 3,097 s over 8 tellen = 0,387125 s per tel = 154,98809 bpm; elastisch (algorithm staat erbij).
near("hand: gewarpt elastisch tempo", hr[0].elastic?.bpm, 60 / (3.097 / 8), 1e-5);
near("hand: gewarpt lengte", hr[0].length, 3.097);
near("hand: fade een kwart tel bij 155 = 0,096774 s", hr[0].fadeIn, 0.25 * 60 / 155);
// Ruw op tel 8 = maat 2, vanaf 1 s, tot 3,097 s (korter dan de 4 tellen = 1,548 s? nee: 4 tellen = 1,5484 s).
near("hand: ruw begin maat 2", hr[1].start, 2);
near("hand: ruw offset", hr[1].offset, 1);
near("hand: ruw lengte = 4 tellen bij 155", hr[1].length, 4 * 60 / 155);
check("hand: één take voor hetzelfde bestand", h.takes.length, 1);
const hm = hd.midiClips![hn("Notes").id][0];
check("hand: midi-blok op maat 1, één maat", [hm.start, hm.bars], [1, 1]);
check("hand: noten", hm.notes.map((x) => [x.pitch, x.start, x.length, x.vel]), [[57, 0, 0.5, 100], [60, 1, 1, 127]]);
// Volume: vasthouden 0,5 tot tel 4 (maat 1), dan lineair naar 1,0 en naar 0,25 op tel 8 (maat 2).
check("hand: automation met sprong", round(hn("Audio").automation!.volume), [[0, -6.0206], [1, -6.0206], [1, 0], [2, -12.0412]]);
// Markers uit een ander programma zijn markers, geen delen (docs/markers.md): Verse op tel 0 (maat 0), Chorus op tel 16
// (maat 4 in 4/4), genummerd 1 en 2 op volgorde; één deel tot vier maten na de laatste marker (maat 8).
check("hand: markers blijven markers", hd.markers?.map((m) => [m.num, m.name, m.at]), [[1, "Verse", 0], [2, "Chorus", 4]]);
check("hand: één deel tot na de laatste marker", hd.sections.map((s) => [s.name, s.bars.length]), [["Song", 8]]);

// Rommel wordt een nette fout, geen crash.
let threw = "";
try {
  readDawproject(zipStore([{ name: "x.txt", data: enc.encode("x") }]));
} catch (e) {
  threw = String((e as Error).message);
}
check("geen project.xml", threw, "No project.xml in this file");

if (failures) {
  console.log(`\nDAWproject: ${failures} fout(en)`);
  process.exit(1);
}
console.log("DAWproject: rondgang, handgemaakt bestand en bouwstenen kloppen");
