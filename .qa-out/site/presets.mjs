// Presets voor effecten (docs/presets.md), headless: de knop in de kop van het effectvenster, ingebouwde presets zetten,
// herkennen welke klopt, een eigen preset bewaren, hernoemen en weggooien (rode bevestiging).
// node .qa-out/site/presets.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/presets.jpg)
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
        case "engine_set_arrangement": window.__specs = [...(window.__specs ?? []), args.spec]; return null;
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
await p.locator(".views.seg .b", { hasText: "Mix" }).first().click();
await settle(600);
const master = p.locator(".mixer .strip.master");
const add = async (name) => {
  await master.locator(".slot.fx.add").first().click();
  const item = p.locator(".ctxmenu button", { hasText: new RegExp(`^${name}`) }).first();
  const there = (await item.count()) === 1;
  if (there) await item.click();
  else await p.keyboard.press("Escape");
  await settle(600);
  // Het venster dat opengaat weer dicht.
  const w = p.locator(".fxwin").last();
  if (there && (await w.count())) await w.locator(".wt button[aria-label]").last().click().catch(() => {});
  await settle(300);
  return there;
};
ok("Compressor in het insertmenu", await add("Compressor"));
await master.locator(".slot.fx:not(.add)").first().click();
await settle(600);
const win = p.locator(".fxwin").last();
const btn = win.locator(".fxpre > button");
ok("knop toont Presets", (await btn.innerText()).trim() === "Presets", await btn.innerText());
await btn.click();
await settle(300);
const menu = p.locator(".ctxmenu");
const text = await menu.innerText();
ok("menu: ingebouwd en bewaren", /BUILT-IN/.test(text) && /Vocal/.test(text) && /Drum bus/.test(text) && /Save preset/.test(text) && !/MY PRESETS/.test(text), text.replace(/\s+/g, " "));
await menu.locator("button", { hasText: /^Vocal$/ }).first().click();
await settle(500);
let ins = (await saved()).mix?.masterInserts ?? [];
ok("Vocal gezet", JSON.stringify(ins[0]?.params) === JSON.stringify({ threshold: -20, ratio: 3, attack: 5, release: 120, makeup: 4 }), JSON.stringify(ins[0]?.params));
ok("knop toont Vocal", (await btn.innerText()).trim() === "Vocal");
// Een schuif verzetten: dan is het geen preset meer.
const sl = win.locator("input[type=range]").first();
const bb = await sl.boundingBox();
await p.mouse.click(bb.x + bb.width * 0.2, bb.y + bb.height / 2);
await settle();
ok("verzet: weer Presets", (await btn.innerText()).trim() === "Presets", await btn.innerText());
// Bewaren als eigen preset.
await btn.click();
await settle(300);
await p.locator(".ctxmenu button", { hasText: "Save preset" }).click();
await settle(300);
await p.locator(".ask .asktext").fill("My vocal");
await p.keyboard.press("Enter");
await settle(500);
ok("knop toont de eigen naam", (await btn.innerText()).trim() === "My vocal", await btn.innerText());
const own = await p.evaluate(() => JSON.parse(localStorage.getItem("ohmydaw-presets") ?? "[]"));
ok("op deze computer bewaard", own.length === 1 && own[0].name === "My vocal" && own[0].type === "comp", JSON.stringify(own));
await btn.click();
await settle(300);
ok("menu: MY PRESETS", /MY PRESETS/.test(await p.locator(".ctxmenu").innerText()));
if (process.env.DEVLOG) {
  await p.mouse.move(10, 10);
  const wb = await win.boundingBox();
  const mb = await p.locator(".ctxmenu").boundingBox();
  const x0 = Math.min(wb.x, mb.x) - 20, y0 = Math.min(wb.y, mb.y) - 20;
  const x1 = Math.max(wb.x + wb.width, mb.x + mb.width) + 20, y1 = Math.max(wb.y + wb.height, mb.y + mb.height) + 20;
  await p.screenshot({ path: "public/devlog/presets.jpg", quality: 82, clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } });
}
// Elders gekozen: Drum bus, en terug naar de eigen.
await p.locator(".ctxmenu button", { hasText: /^Drum bus$/ }).click();
await settle(400);
ok("Drum bus gezet", (await btn.innerText()).trim() === "Drum bus");
await btn.click();
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^My vocal$/ }).click();
await settle(400);
ok("terug naar de eigen", (await btn.innerText()).trim() === "My vocal");
// Hernoemen en weggooien (rode bevestiging).
await btn.click();
await settle(300);
await p.locator(".ctxmenu button", { hasText: "Rename" }).click();
await settle(300);
await p.locator(".ask .asktext").fill("Vocal 2");
await p.keyboard.press("Enter");
await settle(400);
ok("hernoemd", (await btn.innerText()).trim() === "Vocal 2");
await btn.click();
await settle(300);
await p.locator(".ctxmenu button", { hasText: "Delete" }).click();
await settle(300);
ok("weggooien vraagt rood", (await p.locator(".ask .b.danger").count()) === 1);
await p.locator(".ask .b.danger").click();
await settle(400);
const after = await p.evaluate(() => [JSON.parse(localStorage.getItem("ohmydaw-presets") ?? "[]").length, JSON.parse(localStorage.getItem("ohmydaw-presets-deleted") ?? "[]").length]);
ok("weg, en onthouden als weggegooid", JSON.stringify(after) === "[0,1]", JSON.stringify(after));
ok("knop weer Presets", (await btn.innerText()).trim() === "Presets");
// De preset is weg, de instelling van het effect (die van de eigen preset) blijft.
ins = (await saved()).mix?.masterInserts ?? [];
ok("instelling blijft", ins[0]?.params.threshold === own[0].params.threshold && ins[0]?.params.makeup === 4, JSON.stringify(ins[0]?.params));
await b.close();
console.log(fails ? `\n${fails} fout(en)` : "\nPresets: alles goed");
process.exit(fails ? 1 : 0);
