// De EQ met acht banden (docs/eq.md), headless met een nagebootste motor: het venster heeft een grafiek en acht banden,
// een punt slepen zet frequentie en gain, het wiel de Q, dubbelklik op een lege plek zet een vrije band aan als klok,
// typen in een getal, de knop van een band zet hem aan; alles staat in het project. Het spectrum van de master komt uit
// engine_scope (hier drie sinussen) en wordt getekend. Zonder geluid.
// node .qa-out/site/eq.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/eq.jpg)
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => {
  const SR = 48000;
  window.__calls = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  let count = 0n;
  let t0 = 0;
  // Wat de motor aftakt: 100 Hz, 1 kHz en 6 kHz, plus een beetje ruis.
  const scope = (targets, frames) => {
    const n = targets.length;
    const buf = new ArrayBuffer(4 + n * (8 + frames * 8));
    const v = new DataView(buf);
    v.setUint32(0, SR, true);
    count += BigInt(frames);
    for (let k = 0; k < n; k++) {
      const at = 4 + k * (8 + frames * 8);
      v.setBigUint64(at, count, true);
      const l = new Float32Array(buf, at + 8, frames);
      const r = new Float32Array(buf, at + 8 + frames * 4, frames);
      for (let i = 0; i < frames; i++) {
        const t = (t0 + i) / SR;
        const s = 0.3 * Math.sin(2 * Math.PI * 100 * t) + 0.1 * Math.sin(2 * Math.PI * 1000 * t) + 0.03 * Math.sin(2 * Math.PI * 6000 * t) + (Math.random() - 0.5) * 0.002;
        l[i] = s;
        r[i] = s * 0.9;
      }
    }
    t0 += frames;
    return buf;
  };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
      if (cmd.startsWith("engine_")) window.__calls.push([cmd, args]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info;
        case "engine_scope": return scope(args.targets, args.frames);
        case "engine_missing_samples": return [];
        case "engine_status_bin": throw new Error("command not found");
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 0, inputLatencyMs: 0, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        default: return null;
      }
    },
  };
});
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);
const settle = (ms = 400) => p.waitForTimeout(ms);
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};
// Een EQ op de master, in Mix.
await p.locator(".views.seg .b", { hasText: "Mix" }).first().click();
await settle(600);
const master = p.locator(".mixer .strip.master");
await master.locator(".slot.fx.add").first().click();
await p.locator(".ctxmenu button", { hasText: /^EQ/ }).first().click();
await settle(800);
const win = p.locator(".fxwin.eqwin");
ok("EQ-venster met grafiek", (await win.count()) === 1 && (await win.locator("canvas.eqgraph").count()) === 1);
ok("acht banden", (await win.locator(".eqband").count()) === 8);
const params = async () => (await saved()).mix?.masterInserts?.[0]?.params ?? {};
let pr = await params();
ok("nieuw: 49 parameters, band 1 en 8 uit", Object.keys(pr).length === 49 && pr.b1on === 0 && pr.b8on === 0 && pr.b4freq === 1000, JSON.stringify([pr.b1on, pr.b8on, pr.b4freq]));

// Het grafiekvlak: x logaritmisch 20 Hz tot 20 kHz, y +-18 dB met 10 px rand.
const g = await win.locator("canvas.eqgraph").boundingBox();
const X = (f) => g.x + (g.width * Math.log(f / 20)) / Math.log(1000);
const Y = (db) => g.y + g.height / 2 - (db * (g.height / 2 - 10)) / 18;
// Punt 4 (klok op 1 kHz, 0 dB) naar 2 kHz en +6 dB.
await p.mouse.move(X(1000), Y(0));
await p.mouse.down();
await p.mouse.move(X(2000), Y(6), { steps: 8 });
await p.mouse.up();
await settle();
pr = await params();
ok("slepen: band 4 naar ~2 kHz, ~+6 dB", Math.abs(pr.b4freq - 2000) < 60 && Math.abs(pr.b4gain - 6) < 0.3, JSON.stringify([pr.b4freq, pr.b4gain]));
// Wiel boven het punt: smaller (hogere Q).
await p.mouse.move(X(pr.b4freq), Y(pr.b4gain));
await p.mouse.wheel(0, -300);
await settle();
pr = await params();
ok("wiel: Q van band 4 omhoog", pr.b4q > 1.5, String(pr.b4q));
// Dubbelklik op een lege plek: band 1 (de eerste die uit staat) wordt een klok op ~300 Hz, -6 dB.
await p.mouse.dblclick(X(300), Y(-6));
await settle();
pr = await params();
ok("dubbelklik: band 1 aan als klok", pr.b1on === 1 && pr.b1type === 0 && Math.abs(pr.b1freq - 300) < 15 && Math.abs(pr.b1gain + 6) <= 0.5, JSON.stringify([pr.b1on, pr.b1type, pr.b1freq, pr.b1gain]));
// Typen: frequentie van band 4 op 2.5k.
const band4 = win.locator(".eqband").nth(3);
await band4.locator(".eqnum").first().dblclick();
await band4.locator("input.eqnum").fill("2.5k");
await band4.locator("input.eqnum").press("Enter");
await settle();
pr = await params();
ok("typen: 2.5k is 2500 Hz", pr.b4freq === 2500, String(pr.b4freq));
// De knop van band 8 zet hem aan (high cut).
await win.locator(".eqband").nth(7).locator(".eqn").click();
await settle();
pr = await params();
ok("band 8 aan", pr.b8on === 1 && pr.b8type === 4, JSON.stringify([pr.b8on, pr.b8type]));
// Dubbelklik op een punt zet de band uit.
await p.mouse.dblclick(X(pr.b1freq), Y(pr.b1gain));
await settle();
pr = await params();
ok("dubbelklik op een punt: band 1 uit", pr.b1on === 0, String(pr.b1on));

// Het spectrum: de motor werd om de master gevraagd en er staat iets in het onderste deel van de grafiek.
const asked = await p.evaluate(() => window.__calls.filter(([c]) => c === "engine_scope").map(([, a]) => a.targets));
ok("engine_scope vraagt de master", asked.some((t) => t[0] === 1), JSON.stringify(asked.slice(-1)));
await settle(600);
const lit = await win.locator("canvas.eqgraph").evaluate((c) => {
  const x = c.getContext("2d");
  // Rond 100 Hz (de sterkste sinus) onderin: niet de achtergrond.
  const px = Math.round((c.width * Math.log(100 / 20)) / Math.log(1000));
  const d = x.getImageData(px, Math.round(c.height * 0.9), 1, 1).data;
  return d[3] > 0;
});
ok("spectrum getekend", lit);
if (process.env.DEVLOG) {
  await p.mouse.move(10, 10);
  const wb = await win.boundingBox();
  await p.screenshot({ path: "public/devlog/eq.jpg", quality: 82, clip: { x: wb.x - 20, y: wb.y - 20, width: wb.width + 40, height: wb.height + 40 } });
}
// Sluiten en weer openen: de banden blijven.
await win.locator(".wt button[aria-label]").last().click();
await settle();
await master.locator(".slot.fx:not(.add):not(.off)").first().click();
await settle(600);
ok("weer open: band 4 op 2.50 k", /2\.50 k/.test(await p.locator(".fxwin.eqwin .eqband").nth(3).innerText()));
await b.close();
console.log(fails ? `\n${fails} fout(en)` : "\nEQ: alles goed");
process.exit(fails ? 1 : 0);
