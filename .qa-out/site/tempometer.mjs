// Tempo uit audio met een geraden maatsoort (docs/tempodetect.md). Een wals op 100 tellen per minuut (accent om de
// drie) in een 4/4-project op 120. Set tempo zet 3/4 in de kaart voor de maten van de region, daarna weer 4/4; Follow
// laat de maatsoort van het project staan. Waarden met de hand uitgerekend.
// node .qa-out/site/tempometer.mjs [adres]   DEVLOG=1 maakt public/devlog/tempo-meter.jpg
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = process.argv[2] ?? "http://localhost:4027";
const SR = 48000;
// 30 tellen van 0,6 s vanaf 0,05 s, tel 1 van elke drie hard; achtsten zacht ertussen.
const HITS = [];
for (let i = 0; i < 30; i++) {
  HITS.push([0.05 + 0.6 * i, i % 3 === 0 ? 1 : 0.6]);
  if (i < 29) HITS.push([0.35 + 0.6 * i, 0.2]);
}
const wavFile = path.join(os.tmpdir(), "ohmydaw-tempometer.wav");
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

// Set tempo. Tel 1 op 0,05 s gaat naar maat 1 (de region schuift 1,95 s: start op maat 0,975). Tien maatstrepen (tel 0,
// 3, ..., 27), dus maat 1 tot 9 in 3/4 op 60 * 3 / 1,8 = 100, en vanaf maat 10 weer 4/4 op 120.
await detect("Set tempo");
let d = await project();
const want = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((bar) => ({ bar, bpm: 100 })).concat([{ bar: 10, bpm: 120 }]);
ok("Set tempo: 3/4 van maat 1 tot 10", JSON.stringify(d?.meters) === JSON.stringify([{ bar: 1, num: 3, den: 4 }, { bar: 10, num: 4, den: 4 }]), JSON.stringify(d?.meters));
ok("Set tempo: maat 1 tot 9 op 100, maat 10 weer 120", d?.bpm === 120 && (d?.tempos ?? []).length === 10 && d.tempos.every((t, i) => t.bar === want[i].bar && near(t.bpm, want[i].bpm, 1e-6)), JSON.stringify(d?.tempos));
let r = regionOf(d);
ok("Set tempo: region op maat 0,975", near(r?.start, 0.975, 1e-9), String(r?.start));
const toast = await p.locator(".toasts").innerText().catch(() => "");
ok("melding met de maatsoort", toast.includes("100.0 BPM, 9 bars in 3/4"), JSON.stringify(toast));
if (process.env.DEVLOG) {
  await p.locator(".tempowrap").first().click({ button: "right" });
  await p.locator(".ctxmenu button", { hasText: "Time signature ruler" }).click().catch(() => {});
  await p.waitForTimeout(400);
  await p.locator(".tempowrap").first().click({ button: "right" });
  await p.locator(".ctxmenu button", { hasText: "Tempo ruler" }).click().catch(() => {});
  await p.waitForTimeout(600);
  // Verbergen, niet weghalen: React beheert .toasts en struikelt anders bij de volgende melding.
  const hide = await p.addStyleTag({ content: ".toasts{visibility:hidden!important}" });
  const shot = await p.locator(".edit").first().boundingBox();
  await p.screenshot({ path: "public/devlog/tempo-meter.jpg", type: "jpeg", quality: 80, clip: { x: shot.x, y: shot.y, width: Math.min(1100, shot.width), height: 330 } });
  await hide.evaluate((e) => e.remove());
}
await p.locator(".tl").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
await p.keyboard.press(`${mod}+Z`);
d = await project();
ok("undo: geen maatsoorten en tempo's", !(d?.meters ?? []).length && !(d?.tempos ?? []).length && regionOf(d)?.start === 0, JSON.stringify([d?.meters, d?.tempos]));

// Follow: de maatsoort van het project blijft; tel 1 op maat 1 (start 1 - 0,05 * 100 / 60 / 4).
await detect("Follow");
d = await project();
r = regionOf(d);
ok("Follow: maatsoort blijft", !(d?.meters ?? []).length, JSON.stringify(d?.meters));
ok("Follow: tel 1 op maat 1", near(r?.start, 1 - 0.05 * 100 / 60 / 4, 1e-9), String(r?.start));
await b.close();
console.log(bad ? `${bad} FOUT` : "Tempo met maatsoort: alles klopt.");
process.exit(bad ? 1 : 0);
