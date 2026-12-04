// Tempo uit audio (docs/tempodetect.md), headless met een nagebootste app. Eén opname op 100 tellen per minuut in een
// project op 120; de motor geeft de aanslagen. Regionmenu Detect tempo: Set tempo (de kaart, de region op een hele maat)
// en Follow (de region elastisch met een marker per tel), elk één undo-stap. Waarden met de hand uitgerekend.
// node .qa-out/site/tempodetect.mjs [adres]   DEVLOG=1 maakt public/devlog/tempo-detect.jpg
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = process.argv[2] ?? "http://localhost:4027";
const SR = 48000;
// 32 tellen van 0,6 s vanaf 0,05 s, tel 1 hard; achtsten zacht ertussen.
const HITS = [];
for (let i = 0; i < 32; i++) {
  HITS.push([0.05 + 0.6 * i, i % 4 === 0 ? 1 : 0.6]);
  if (i < 31) HITS.push([0.35 + 0.6 * i, 0.2]);
}
const wavFile = path.join(os.tmpdir(), "ohmydaw-tempodetect.wav");
{
  const n = SR * 20, buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  const x = new Float64Array(n);
  for (const [t, s] of HITS) for (let i = 0; i < SR * 0.12; i++) x[Math.round(t * SR) + i] += s * rnd() * Math.exp(-i / (SR * 0.02));
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i] * 0.5)) * 32000), 44 + i * 2);
  fs.writeFileSync(wavFile, buf);
}

const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.setDefaultTimeout(20000);
p.setDefaultNavigationTimeout(120000);
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
p.on("console", (m) => m.type() === "error" && console.log("console", m.text().slice(0, 300)));
let bad = 0;
const ok = (name, cond, extra = "") => { if (!cond) bad++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
const near = (a, b, e) => typeof a === "number" && Math.abs(a - b) <= e;

await ctx.addInitScript((hits) => {
  try { localStorage.setItem("ohmydaw-dev-engine", "new"); } catch {}
  const SR = 48000;
  const log = (window.__calls = []);
  const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } },
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0,
    unregisterCallback: () => {},
    convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      log.push([cmd, args && !(args instanceof Uint8Array) ? args : null]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_ensure": case "engine_start": return info;
        case "engine_missing_samples": return [];
        case "engine_take_transients": {
          const out = new ArrayBuffer(hits.length * 12);
          const v = new DataView(out);
          hits.forEach(([t, s], i) => { v.setFloat64(i * 12, t, true); v.setFloat32(i * 12 + 8, s, true); });
          return out;
        }
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, tick: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: null, inputLatencyMs: null, dropouts: 0, laps: 0 };
        case "engine_devices": return [];
        case "engine_midi_ports": return [];
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        default: return null;
      }
    },
  };
}, HITS);
const mod = process.platform === "darwin" ? "Meta" : "Control";

await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
const id = new URL(p.url()).pathname.split("/").pop();
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const lane = () => p.locator(".lane.trk[data-track]:not(.isgroup)").first();
await p.locator(".v.click.tempo").first().click();
await p.locator("input.v.edit.tempo").fill("120");
await p.keyboard.press("Enter");
await p.waitForTimeout(400);
await lane().locator(".hd .nm").click();
await p.locator("input[type=file][accept^=audio]").first().setInputFiles(wavFile);
await p.waitForTimeout(2000);
const rg = () => lane().locator(".clip.rg");
ok("een region", (await rg().count()) === 1);

// Het project zoals het bewaard is (IndexedDB makemusic, vak projects).
const project = async () => {
  await p.waitForTimeout(1200);
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => {
      const g = rq.result.transaction("projects").objectStore("projects").get(id);
      g.onsuccess = () => res(g.result?.data ?? null);
    };
  }), id);
};
const regionOf = (d) => Object.values(d.regions ?? {}).flat()[0];
const detect = async (which) => {
  await p.locator(".edit").first().evaluate((e) => { e.scrollLeft = 0; }).catch(() => {});
  const bb = await rg().first().boundingBox();
  await p.mouse.click(bb.x + 30, bb.y + bb.height - 8, { button: "right" });
  await p.waitForSelector(".ctxmenu");
  const row = p.locator(".ctxmenu .choice, .ctxmenu [role=group]", { hasText: "Detect tempo" }).first();
  const btn = (await row.count()) ? row.locator("button", { hasText: new RegExp(`^${which}$`) }) : p.locator(".ctxmenu button", { hasText: new RegExp(`^${which}$`) });
  if (process.env.DEVLOG && which === "Set tempo") await p.screenshot({ path: ".qa-out/site/tempodetect-menu.png" });
  await btn.first().click();
  await p.waitForTimeout(800);
};

// Set tempo. Tel 1 op 0,05 s ligt voor maat 0 niet te halen, dus op maat 1: de region schuift 1,95 s (start op maat
// 0,975 bij 120). Maat 1 tot 7 op 100 (een maat is 2,4 s), vanaf maat 8 weer 120.
await detect("Set tempo");
let d = await project();
const want = [1, 2, 3, 4, 5, 6, 7].map((bar) => ({ bar, bpm: 100 })).concat([{ bar: 8, bpm: 120 }]);
ok("Set tempo: tempo op maat 0 blijft 120", d?.bpm === 120, String(d?.bpm));
ok("Set tempo: maat 1 tot 7 op 100, maat 8 weer 120", (d?.tempos ?? []).length === 8 && d.tempos.every((t, i) => t.bar === want[i].bar && near(t.bpm, want[i].bpm, 1e-6)), JSON.stringify(d?.tempos));
let r = regionOf(d);
ok("Set tempo: region op maat 0,975, niet elastisch", near(r?.start, 0.975, 1e-9) && !r?.elastic, JSON.stringify({ start: r?.start, elastic: r?.elastic }));
const toast = await p.locator(".toasts").innerText().catch(() => "");
ok("melding", toast.includes("100.0 BPM, 7 bars"), JSON.stringify(toast));
if (process.env.DEVLOG) {
  await p.locator(".tl").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await p.screenshot({ path: ".qa-out/site/tempodetect-adapt.png" });
}
await p.locator(".tl").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
await p.keyboard.press(`${mod}+Z`);
d = await project();
ok("undo: geen wisselingen, region op 0", !(d?.tempos ?? []).length && regionOf(d)?.start === 0, JSON.stringify([d?.tempos, regionOf(d)?.start]));

// Follow: elastisch op 100 met een marker per tel; tel 1 (kwart 0,05 * 100 / 60 = 0,0833 in de region) op maat 1:
// start 1 - 0,0833 / 4 = 0,979167.
await detect("Follow");
d = await project();
r = regionOf(d);
ok("Follow: elastisch op 100", near(r?.elastic?.bpm, 100, 1e-6), String(r?.elastic?.bpm));
ok("Follow: 32 markers op gelijke afstand", r?.elastic?.markers?.length === 32 && r.elastic.markers.every(([f, at], i) => near(f, 0.05 + 0.6 * i, 1e-9) && near(at, 0.05 + 0.6 * i, 1e-9)), String(r?.elastic?.markers?.length));
ok("Follow: tel 1 op maat 1", near(r?.start, 1 - 0.05 * 100 / 60 / 4, 1e-9), String(r?.start));
ok("Follow: tempo van het project blijft", d?.bpm === 120 && !(d?.tempos ?? []).length);

if (process.env.DEVLOG) {
  await p.keyboard.press(`${mod}+Z`);
  await p.waitForTimeout(500);
  await detect("Set tempo");
  await p.locator(".tempowrap").first().click({ button: "right" });
  await p.locator(".ctxmenu button", { hasText: "Tempo ruler" }).click();
  await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector(".toasts")?.remove());
  const shot = await p.locator(".edit").first().boundingBox();
  await p.screenshot({ path: "public/devlog/tempo-detect.jpg", type: "jpeg", quality: 80, clip: { x: shot.x, y: shot.y, width: Math.min(1100, shot.width), height: 330 } });
}
await b.close();
console.log(bad ? `${bad} FOUT` : "Tempo uit audio: alles klopt.");
process.exit(bad ? 1 : 0);
