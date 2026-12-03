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
// (sporen met effecten als vooraf uitgerekende stem).
//
// node scripts/parity.mjs [adres]      (standaard http://localhost:4027)
// Playwright: PLAYWRIGHT=<pad naar node_modules/playwright> als hij niet in dit project staat.

import { execFileSync } from "node:child_process";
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
execFileSync("cargo", ["run", "-q", "-p", "ohmydaw-engine", "--example", "render", "--", dir], { stdio: "inherit", env });

let fail = false;
for (const c of [0, 1]) {
  const web = f32(data.mix[c]);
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
// KEEP=1: de map laten staan (om de motor er los opnieuw op te draaien).
if (!process.env.KEEP) fs.rmSync(dir, { recursive: true, force: true });
else console.log(`map: ${dir}`);
return fail;
}

let failed = false;
for (const variant of ["gewoon", "tape", "automation", "effecten", "oud"]) {
  console.log(`Proefproject ${variant}:`);
  if (await run(variant)) failed = true;
}
if (failed) {
  console.log(`Motor en browser klinken niet gelijk (drempel ${LIMIT_DB} dB).`);
  process.exit(1);
}
console.log("Motor en browser klinken gelijk.");
