// Comping per stuk (docs/comping.md), headless met een nagebootste app. Twee opnames op één spoor (twee takes), de
// takebanen open. Vegen op het raster over de onderste take, Alt-vegen vrij, een klik kiest het hele stuk; crossfades
// van 10 ms op de naden; terugvegen geeft weer één region. Waarden met de hand uitgerekend (120 bpm: een maat is 2 s).
// node .qa-out/site/comping.mjs [adres]   DEVLOG=1 maakt public/devlog/comping.jpg
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = process.argv[2] ?? "http://localhost:4027";
const SR = 48000;
const wav = (file, freq) => {
  const n = SR * 16, buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / SR) * (0.3 + 0.25 * Math.sin(i / SR * 3)) * 32000), 44 + i * 2);
  fs.writeFileSync(file, buf);
};
const wavA = path.join(os.tmpdir(), "ohmydaw-comp-a.wav");
const wavB = path.join(os.tmpdir(), "ohmydaw-comp-b.wav");
wav(wavA, 220);
wav(wavB, 330);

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
}, []);
const mod = process.platform === "darwin" ? "Meta" : "Control";
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); localStorage.removeItem("ohmydaw-mouse"); });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
const id = new URL(p.url()).pathname.split("/").pop();
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
await p.locator(".v.click.tempo").first().click();
await p.locator("input.v.edit.tempo").fill("120");
await p.keyboard.press("Enter");
await p.waitForTimeout(400);
const lane = () => p.locator(".lane.trk[data-track]:not(.isgroup):not(.take)").first();
for (const f of [wavA, wavB]) {
  await lane().locator(".hd .nm").click();
  await p.locator(".tl").first().click({ position: { x: 2, y: 5 } }).catch(() => {});
  await lane().locator(".hd .nm").click();
  await p.locator("input[type=file][accept^=audio]").first().setInputFiles(f);
  await p.waitForTimeout(2000);
}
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
let d = await project();
const regs = (d) => Object.values(d.regions ?? {}).flat().sort((a, b) => a.start - b.start);
// De takes openklappen (het takes-vak in de kop).
await lane().locator(".hd").getByText(/2 takes/).first().click();
await p.waitForTimeout(800);
const takes = p.locator(".lane.trk.take:has(.tname)");
ok("twee takebanen", (await takes.count()) === 2, String(await takes.count()));
// De nieuwste (B) staat bovenaan en klinkt nu; de onderste is A.
const laneB = takes.nth(0);
const laneA = takes.nth(1);
const tB = regs(d)[0].takeId;
ok("B klinkt over de hele lengte", regs(d).length === 1 && regs(d)[0].length === 16);
const bb = await laneA.locator(".clip.pickable").boundingBox();
const bw = (bb.width + 1) / 8;
const xAt = (bar) => bb.x + bar * bw;
const swipe = async (l, from, to, alt = false) => {
  const y = (await l.locator(".clip.pickable").boundingBox()).y + 12;
  if (alt) await p.keyboard.down("Alt");
  await p.mouse.move(xAt(from), y);
  await p.mouse.down();
  await p.mouse.move((xAt(from) + xAt(to)) / 2, y, { steps: 4 });
  await p.mouse.move(xAt(to), y, { steps: 4 });
  await p.mouse.up();
  if (alt) await p.keyboard.up("Alt");
  await p.waitForTimeout(300);
};
const show = (list) => JSON.stringify(list.map((r) => [r.takeId === tB ? "B" : "A", +r.start.toFixed(6), +r.offset.toFixed(6), +r.length.toFixed(6), r.fadeIn, r.fadeOut]));
const nr = (a, b) => near(a, b, 1e-6);
const is = (r, take, start, offset, length, fi, fo) => (r?.takeId === tB) === (take === "B") && nr(r.start, start) && nr(r.offset, offset) && nr(r.length, length) && nr(r.fadeIn, fi) && nr(r.fadeOut, fo);

// 1. Vegen over A van maat 2,2 tot 3,8 (raster 1 maat): maat 2 tot 4 uit A (4 tot 8 s), crossfades van 10 ms.
await swipe(laneA, 2.2, 3.8);
d = await project();
let L = regs(d);
const step1 = L.length === 3 && is(L[0], "B", 0, 0, 4.005, 0, 0.01) && is(L[1], "A", 1.9975, 3.995, 4.01, 0.01, 0.01) && is(L[2], "B", 3.9975, 7.995, 8.005, 0.01, 0);
ok("vegen op het raster: maat 2 tot 4 uit A met crossfades", step1, show(L));
if (process.env.DEVLOG) await p.screenshot({ path: ".qa-out/site/comping-1.png" });

// 2. Alt: vrij, B van maat 2,5 tot 3,25 (5 tot 6,5 s) midden in het stuk van A.
await swipe(laneB, 2.5, 3.25, true);
d = await project();
L = regs(d);
ok("Alt-vegen vrij: B van 2,5 tot 3,25", L.length === 5 && is(L[1], "A", 1.9975, 3.995, 1.01, 0.01, 0.01) && is(L[2], "B", 2.4975, 4.995, 1.51, 0.01, 0.01) && is(L[3], "A", 3.2475, 6.495, 1.51, 0.01, 0.01), show(L));

// 3. Een klik op A boven dat stuk van B: het hele stuk wordt A, de naden verdwijnen (A weer één region).
await p.mouse.click(xAt(2.9), (await laneA.locator(".clip.pickable").boundingBox()).y + 12);
await p.waitForTimeout(300);
d = await project();
L = regs(d);
ok("klik kiest het hele stuk, A weer aaneen", L.length === 3 && is(L[1], "A", 1.9975, 3.995, 4.01, 0.01, 0.01), show(L));
const lit = await laneA.locator(".dim").count();
ok("baan A: twee gedimde stukken (voor en na)", lit === 2, String(lit));

// 4. B terug over maat 2 tot 4: weer één region uit B, zonder fades.
await swipe(laneB, 2, 4);
d = await project();
L = regs(d);
ok("terugvegen: één region uit B", L.length === 1 && is(L[0], "B", 0, 0, 16, 0, 0), show(L));
await p.locator(".tl").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
await p.keyboard.press(`${mod}+Z`);
d = await project();
ok("undo: weer drie stukken", regs(d).length === 3, show(regs(d)));

if (process.env.DEVLOG) {
  await swipe(laneB, 2.5, 3.25, true);
  await p.waitForTimeout(500);
  const box = await p.locator(".edit").first().boundingBox();
  await p.screenshot({ path: "public/devlog/comping.jpg", type: "jpeg", quality: 80, clip: { x: box.x, y: box.y + 110, width: Math.min(1100, box.width), height: 300 } });
}
await b.close();
console.log(bad ? `${bad} FOUT` : "Comping per stuk: alles klopt.");
process.exit(bad ? 1 : 0);
