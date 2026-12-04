// De analyzer (docs/analyzer.md), headless met een nagebootste motor: Mod+Alt+Y opent hem, de bron is de master en
// daarna een spoor (engine_scope krijgt 1 en dan 2), het spectrum en de goniometer worden getekend, correlatie en
// breedte kloppen bij links een sinus en rechts dezelfde sinus omgekeerd op halve sterkte (-1 en 90%), de keuze blijft
// na sluiten en openen. Zonder geluid.
// node .qa-out/site/analyzer.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/analyzer.jpg)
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
  // Wat de motor aftakt: 100 Hz, 1 kHz en 6 kHz; rechts hetzelfde omgekeerd op halve sterkte (plus een beetje ruis).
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
        const s = 0.3 * Math.sin(2 * Math.PI * 100 * t) + 0.1 * Math.sin(2 * Math.PI * 1000 * t) + 0.03 * Math.sin(2 * Math.PI * 6000 * t) + (Math.random() - 0.5) * 0.0002;
        l[i] = s;
        r[i] = -0.5 * s;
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
const mod = process.platform === "darwin" ? "Meta" : "Control";
const win = p.locator(".anwin");
await p.locator(".tl").first().click({ position: { x: 300, y: 10 } }).catch(() => {});
await p.keyboard.press(`${mod}+Alt+y`);
await settle(3000);
ok("venster open met spectrum en goniometer", (await win.count()) === 1 && (await win.locator("canvas.anspec").count()) === 1 && (await win.locator(".angonio canvas").count()) === 1);
const asked = () => p.evaluate(() => window.__calls.filter(([c]) => c === "engine_scope").map(([, a]) => a.targets[0]));
let t = await asked();
ok("vraagt de master (1)", t.length > 3 && t.at(-1) === 1, JSON.stringify(t.slice(-3)));
const corr = Number(await win.locator(".anmeter b").first().innerText());
const width = parseInt(await win.locator(".anmeter b").nth(1).innerText());
ok("correlatie tegengesteld (~ -1)", corr < -0.95, String(corr));
ok("breedte ~90%", width >= 85 && width <= 92, String(width));
const lit = (sel, fx, fy) => win.locator(sel).evaluate((c, [fx, fy]) => {
  const d = c.getContext("2d").getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data;
  return d[3] > 0;
}, [fx, fy]);
// 100 Hz op de log-as (20 Hz tot 20 kHz) onderin, en een punt van de goniometer: links groot, rechts klein omgekeerd
// geeft x = (R - L) / 2 < 0 en y = (L + R) / 2 > 0, dus linksboven het midden.
ok("spectrum getekend rond 100 Hz", await lit("canvas.anspec", Math.log(5) / Math.log(1000), 0.95));
const gonio = await win.locator(".angonio canvas").evaluate((c) => {
  const g = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let ul = 0, ur = 0;
  for (let y = 0; y < c.height / 2 - 4; y++) for (let x = 0; x < c.width; x++) {
    if (Math.abs(x - c.width / 2) < c.width / 20) continue;
    const a = g[(y * c.width + x) * 4 + 3];
    if (a > 60 && g[(y * c.width + x) * 4 + 1] > 150) (x < c.width / 2 ? ul++ : ur++);
  }
  return { ul, ur };
});
ok("goniometer: punten linksboven, niet rechtsboven", gonio.ul > 20 && gonio.ul > gonio.ur * 5, JSON.stringify(gonio));
if (process.env.DEVLOG) {
  await p.mouse.move(10, 10);
  const wb = await win.boundingBox();
  await p.screenshot({ path: "public/devlog/analyzer.jpg", quality: 82, clip: { x: wb.x - 20, y: wb.y - 20, width: wb.width + 40, height: wb.height + 40 } });
}
// Een spoor als bron: de motor krijgt 2 (spoor 0 van het arrangement, dat er pas is als de motor speelt).
await win.locator(".wt .osel").click();
await p.locator(".selmenu [role=option]").last().click();
await p.locator(".tl").first().click({ position: { x: 300, y: 10 } }).catch(() => {});
await p.keyboard.press("Space");
await settle(1200);
t = await asked();
ok("spoor als bron (2)", t.at(-1) === 2, JSON.stringify(t.slice(-3)));
await win.locator(".wt button[aria-label]").last().click();
await settle();
ok("dicht", (await win.count()) === 0);
await p.keyboard.press(`${mod}+Alt+y`);
await settle(800);
t = await asked();
ok("weer open: keuze bewaard", (await win.count()) === 1 && t.at(-1) === 2, JSON.stringify(t.slice(-2)));
await b.close();
console.log(fails ? `\n${fails} fout(en)` : "\nAnalyzer: alles goed");
process.exit(fails ? 1 : 0);
