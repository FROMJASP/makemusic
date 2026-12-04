// Klinkt de motor van de app hetzelfde als de browser? Rekent een vast
// proefproject uit via de export van de browser (/dev/parity) en via de motor
// (cargo example render), en vergelijkt het geluid monster voor monster.
// Faalt als het verschil boven de drempel komt.
//
// Twee keer: het gewone proefproject en hetzelfde met de tape-stand aan op een
// ander tempo dan de opnames (varispeed: de motor en de export resamplen allebei).
// En een derde keer met automation: volume, pan, een EQ-parameter, een groep en de master.
// Een vierde met alle vijf ingebouwde effecten op sporen, een groep en de master, live
// in de motor (app 0.24.0 en later), en een vijfde zoals een oudere app het krijgt
// (sporen met effecten als vooraf uitgerekende stem). En sends: pre en post naar aux-sporen
// met effecten, een aux in een groep, een aux die naar een aux stuurt. En sidechain: compressors
// met een sleutel van een ander spoor (post en pre fader, via een stille aux, een geweigerde kring).
// En tempo: tempo- en maatsoortwisselingen (sprong, ramp, 3/4 en 7/8) onder regions, drums,
// automation en een MIDI-spoor. En drumoud: het drumspoor als oud `kind: "drums"`, zonder omzetten.
// Bij elke variant ook freeze: elk spoor met inserts of instrument bevroren moet als live klinken
// (engine/examples/freeze.rs, onder -100 dB).
// En stretch: elastische regions over tempowissels heen, getransponeerd (docs/stretch.md). Die rekent
// alleen de motor, ook bij exporteren; hier dus afspelen (rekenthread, takes van schijf) tegen de
// export van de motor (BounceJob). En warp: warp-markers binnen regions, gekwantiseerd (docs/quantize.md),
// ook twee regions gekoppeld; zelfde weg als stretch.
//
// node scripts/parity.mjs [adres]      (standaard http://localhost:4027)
// Playwright: PLAYWRIGHT=<pad naar node_modules/playwright> als hij niet in dit project staat.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ?? "playwright");
const base = process.argv[2] ?? "http://localhost:4027";
const only = process.env.ONLY ? `?only=${process.env.ONLY}` : "";
const LIMIT_DB = -50; // verschil ten opzichte van het signaal, als RMS

async function run(variant) {
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const page = await b.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const q = new URLSearchParams(only.slice(1));
if (variant === "tape") q.set("tape", "1");
if (variant === "automation") q.set("auto", "1");
if (variant === "effecten") q.set("fx", "1");
if (variant === "oud") q.set("legacy", "1");
if (variant === "midi") q.set("midi", "1");
if (variant === "sends") q.set("sends", "1");
if (variant === "sidechain") q.set("sc", "1");
if (variant === "tempo") q.set("tempo", "1");
if (variant === "drumoud") q.set("raw", "1");
if (variant === "stretch") q.set("stretch", "1");
if (variant === "warp") q.set("warp", "1");
if (variant === "stem") q.set("voice", "1");
if (variant === "tune") q.set("tune", "1");
if (variant === "mod") q.set("mod", "1");
if (variant === "session") q.set("session", "1");
await page.goto(`${base}/dev/parity${q.size ? `?${q}` : ""}`, { waitUntil: "networkidle" });
await page.waitForFunction(() => /klaar|fout/.test(document.querySelector("#parity")?.textContent ?? ""), null, { timeout: 120000 });
const state = await page.textContent("#parity");
if (state !== "klaar") throw new Error(`pagina: ${state} ${errors.join(" ")}`);
const data = await page.evaluate(() => window.__parity);
await b.close();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ohmydaw-parity-"));
const f32 = (b64) => {
  const buf = Buffer.from(b64, "base64");
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
};
data.samples.forEach((s, i) => s.channels.forEach((c, k) => fs.writeFileSync(path.join(dir, `${i}-${k}.f32`), Buffer.from(c, "base64"))));
fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ sampleRate: data.sampleRate, frames: data.frames, samples: data.samples.map((s) => ({ id: s.id, channels: s.channels.length })) }));
fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(data.spec));
// Rust staat vaak alleen in ~/.cargo/bin, niet in het pad van een script.
const env = { ...process.env, PATH: `${path.join(os.homedir(), ".cargo", "bin")}${path.delimiter}${process.env.PATH}` };
const stretch = variant === "stretch" || variant === "warp";
execFileSync("cargo", ["run", "-q", "-p", "ohmydaw-engine", "--example", "render", "--", dir], { stdio: "inherit", env: stretch ? { ...env, DISK: "1", OHMYDAW_STRETCH_DIR: path.join(dir, "stretch"), OHMYDAW_STRETCH_DISK_SECONDS: "0.5" } : env });
if (stretch) execFileSync("cargo", ["run", "-q", "-p", "ohmydaw-engine", "--example", "render", "--", dir], { stdio: "inherit", env: { ...env, BOUNCE: "1" } });
// Freeze (docs/offline.md): elk spoor met inserts of instrument bevroren klinkt als live (in de motor zelf).
let freezeFail = false;
try {
  execFileSync("cargo", ["run", "-q", "-p", "ohmydaw-engine", "--example", "freeze", "--", dir], { stdio: "inherit", env });
} catch {
  freezeFail = true;
}

// MIDI-sporen klinken alleen in de motor: hier een losse rekensom van het eigen
// instrument (dezelfde formule als engine/src/synth.rs, apart uitgeschreven) erbij.
const ref = data.midiRef && !process.env.NOREF ? midiMix(data.midiRef, data.sampleRate, data.frames) : null;
let fail = freezeFail;
for (const c of [0, 1]) {
  const web = stretch ? new Float32Array(fs.readFileSync(path.join(dir, `bounce-${c}.f32`)).buffer.slice(0)) : f32(data.mix[c]);
  if (ref && !stretch) for (let i = 0; i < web.length; i++) web[i] += ref[c][i];
  const eng = new Float32Array(fs.readFileSync(path.join(dir, `engine-${c}.f32`)).buffer.slice(0));
  let sig = 0, err = 0, max = 0, at = 0;
  for (let i = 0; i < web.length; i++) {
    const d = eng[i] - web[i];
    sig += web[i] * web[i];
    err += d * d;
    if (Math.abs(d) > max) { max = Math.abs(d); at = i; }
  }
  const rel = 10 * Math.log10(err / Math.max(sig, 1e-12));
  const side = c ? "rechts" : "links";
  console.log(`${side}: verschil ${rel.toFixed(1)} dB t.o.v. het signaal, grootste afwijking ${max.toFixed(5)} op ${(at / data.sampleRate).toFixed(3)} s`);
  if (!(rel < LIMIT_DB)) fail = true;
}
// Vingerafdruk van wat de motor en de export maakten: zo is na een ombouw te zien of het bit voor bit gelijk bleef.
const sha = (bufs) => { const h = createHash("sha256"); for (const x of bufs) h.update(x); return h.digest("hex").slice(0, 16); };
// Wat de motor voor het drumspoor krijgt (spec en stem): gelijk voor en na een ombouw is bit voor bit hetzelfde geluid.
const drm = data.spec.tracks.find((t) => t.id === "drm");
const drmIn = data.samples.filter((x) => drm?.regions.some((r) => r.takeId === x.id));
console.log(`drumspoor: spec ${sha([JSON.stringify(drm ?? null)])} stem ${sha(drmIn.flatMap((x) => x.channels.map((c) => Buffer.from(c, "base64"))))}`);
console.log(`afdruk: motor ${sha([0, 1].map((c) => fs.readFileSync(path.join(dir, `engine-${c}.f32`))))} export ${sha(stretch ? [0, 1].map((c) => fs.readFileSync(path.join(dir, `bounce-${c}.f32`))) : data.mix.map((m) => Buffer.from(m, "base64")))}`);
// Stretch: de elastische regions moeten echt anders klinken dan de browser (die ze als tape speelt).
if (stretch) {
  const spec = JSON.stringify(data.spec);
  if (!spec.includes('"elastic"')) { console.log("stretch: geen elastische regions in de spec"); fail = true; }
  // Warp: elke gekwantiseerde region moet meer dan twee punten hebben (de markers knikken de lijn).
  if (variant === "warp") {
    const warps = data.spec.tracks.flatMap((t) => t.regions).filter((r) => r.elastic).map((r) => r.elastic.warp.length);
    console.log(`warp: punten per region ${warps.join(", ")}`);
    if (warps.length < 4 || warps.some((n) => n < 4)) { console.log("warp: markers kwamen niet in de spec"); fail = true; }
  }
}
// KEEP=1: de map laten staan (om de motor er los opnieuw op te draaien).
if (!process.env.KEEP) fs.rmSync(dir, { recursive: true, force: true });
else console.log(`map: ${dir}`);
return fail;
}

const PRESETS = {
  keys: { ratio: 1, i0: 3, i1: 0.3, idecay: 0.4, attack: 0.003, decay: 1.5, sustain: 0, release: 0.25, level: 0.22, detune: 0 },
  bass: { ratio: 1, i0: 2.2, i1: 0.8, idecay: 0.15, attack: 0.003, decay: 0.6, sustain: 0.5, release: 0.08, level: 0.24, detune: 0 },
  pluck: { ratio: 2, i0: 4, i1: 0, idecay: 0.08, attack: 0.002, decay: 0.35, sustain: 0, release: 0.1, level: 0.22, detune: 0 },
  pad: { ratio: 1, i0: 1.2, i1: 1.2, idecay: 1, attack: 0.4, decay: 1, sustain: 0.8, release: 0.8, level: 0.13, detune: 1.006 },
  lead: { ratio: 1, i0: 2.5, i1: 2, idecay: 0.3, attack: 0.01, decay: 0.3, sustain: 0.8, release: 0.12, level: 0.15, detune: 1.003 },
};

function midiMix(m, sr, frames) {
  const out = [new Float64Array(frames), new Float64Array(frames)];
  const barDur = 240 / m.bpm;
  const beat = barDur / 4;
  const master = 10 ** ((m.masterDb ?? 0) / 20);
  for (const tr of m.tracks) {
    const p = PRESETS[tr.preset];
    const held = (t) => (t < p.attack ? t / p.attack : p.sustain + (1 - p.sustain) * Math.exp(-(t - p.attack) / p.decay));
    const x = ((tr.pan + 1) * Math.PI) / 4;
    const g = 10 ** (tr.volumeDb / 20) * master;
    const gl = g * Math.cos(x), gr = g * Math.sin(x);
    // Met een tempokaart komen de noten al in seconden mee (`timed`); anders hier uit het vaste tempo.
    const notes = tr.timed ?? tr.clips.flatMap((c) => {
      const a = (c.offset ?? 0) * 4, b = a + c.bars * 4;
      return c.notes
        .filter((n) => n.start >= a && Math.min(n.start + n.length, b) - n.start > 0)
        .map((n) => ({ start: c.start * barDur + (n.start - a) * beat, length: (Math.min(n.start + n.length, b) - n.start) * beat, pitch: n.pitch, vel: n.vel }));
    });
    {
      for (const n of notes) {
        const len = n.length;
        const s0 = Math.round(n.start * sr);
        const f = 440 * 2 ** ((n.pitch - 69) / 12);
        const vg = p.level * (n.vel / 127) ** 1.6;
        for (let k = 0; s0 + k < frames; k++) {
          const t = k / sr;
          let e;
          if (t < len) e = held(t);
          else {
            const r = (t - len) / p.release;
            if (r >= 1) break;
            e = held(len) * (1 - r) ** 3;
          }
          const idx = p.i1 + (p.i0 - p.i1) * Math.exp(-t / p.idecay);
          let v = Math.sin(2 * Math.PI * f * t + idx * Math.sin(2 * Math.PI * f * p.ratio * t));
          if (p.detune > 0) {
            const fd = f * p.detune;
            v = 0.5 * (v + Math.sin(2 * Math.PI * fd * t + idx * Math.sin(2 * Math.PI * fd * p.ratio * t)));
          }
          out[0][s0 + k] += vg * e * v * gl;
          out[1][s0 + k] += vg * e * v * gr;
        }
      }
    }
  }
  return out;
}

let failed = false;
for (const variant of process.env.VARIANT ? process.env.VARIANT.split(",") : ["gewoon", "tape", "automation", "effecten", "oud", "midi", "sends", "sidechain", "tempo", "drumoud", "stem", "tune", "mod", "session", "stretch", "warp"]) {
  console.log(`Proefproject ${variant}:`);
  if (await run(variant)) failed = true;
}
if (failed) {
  console.log(`Motor en browser klinken niet gelijk (drempel ${LIMIT_DB} dB).`);
  process.exit(1);
}
console.log("Motor en browser klinken gelijk.");
