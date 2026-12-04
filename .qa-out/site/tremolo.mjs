// Saturatie (docs/saturate.md), headless met een nagebootste motor: staat in het insertmenu, komt met zijn standaardwaarden
// in het project, het venster toont de soort als naam (Tape, Tube, Hard clip), een schuif zet de soort, en de motor krijgt
// hem in het arrangement bij Play. Zonder geluid (het geluid zelf: verify-satfx.ts en parity).
// node .qa-out/site/saturate.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/tremolo.jpg)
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
ok("Tremolo in het insertmenu", await add("Tremolo"));
ok("Auto Filter in het insertmenu", await add("Auto Filter"));
let ins = (await saved()).mix?.masterInserts ?? [];
ok("standaardwaarden", JSON.stringify(ins.map((e) => [e.type, e.params])) === JSON.stringify([["tremolo", { rate: 4, depth: 50, shape: 0, spread: 0 }], ["autofilter", { type: 0, freq: 800, depth: 2, rate: 0.5, q: 2, spread: 0, mix: 100 }]]), JSON.stringify(ins));
await master.locator(".slot.fx:not(.add)").first().click();
await settle(600);
let win = p.locator(".fxwin").last();
let text = await win.innerText();
ok("tremolo-venster: 4.00 Hz, 50 %, Sine, 0 °", /4\.00 Hz/.test(text) && /50 %/.test(text) && /Sine/.test(text) && /0 °/.test(text), text.replace(/\s+/g, " ").slice(0, 160));
// De vorm: de derde schuif helemaal naar rechts is Square, het midden Triangle.
let sl = win.locator("input[type=range]").nth(2);
let bb = await sl.boundingBox();
await p.mouse.click(bb.x + bb.width - 2, bb.y + bb.height / 2);
await settle();
ins = (await saved()).mix?.masterInserts ?? [];
ok("vorm: Square", ins[0]?.params.shape === 2 && /Square/.test(await win.innerText()), String(ins[0]?.params.shape));
await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
await settle();
ok("midden: Triangle", /Triangle/.test(await win.innerText()));
await win.locator(".wt button[aria-label]").last().click().catch(() => {});
await settle(300);
await master.locator(".slot.fx:not(.add)").nth(1).click();
await settle(600);
win = p.locator(".fxwin").last();
text = await win.innerText();
ok("filtervenster: Low-pass, 800 Hz, 2 oct, Q 2.0", /Low-pass/.test(text) && /800 Hz/.test(text) && /2 oct/.test(text) && /Q\s+2\.0/.test(text), text.replace(/\s+/g, " ").slice(0, 200));
sl = win.locator("input[type=range]").first();
bb = await sl.boundingBox();
await p.mouse.click(bb.x + bb.width - 2, bb.y + bb.height / 2);
await settle();
ins = (await saved()).mix?.masterInserts ?? [];
ok("soort: Band-pass", ins[1]?.params.type === 2 && /Band-pass/.test(await win.innerText()), String(ins[1]?.params.type));
if (process.env.DEVLOG) {
  await p.mouse.move(10, 10);
  const wb = await win.boundingBox();
  await p.screenshot({ path: "public/devlog/tremolo.jpg", quality: 82, clip: { x: wb.x - 20, y: wb.y - 20, width: wb.width + 40, height: wb.height + 40 } });
}
await win.locator(".wt button[aria-label]").last().click().catch(() => {});
// Play: de motor krijgt de drie effecten op de master. De nagebootste app is oud (anders wil Create een projectmap), dus
// de schakelaar voor tests die doet alsof de motor nieuw is (devNewEngine in nativePlayback.ts).
await p.evaluate(() => localStorage.setItem("ohmydaw-dev-engine", "new"));
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await settle(2000);
await p.locator(".views.seg .b", { hasText: "Edit" }).first().click().catch(() => {});
await settle(400);
await p.keyboard.press("Space");
await settle(1500);
await p.keyboard.press("Space");
const fxs = await p.evaluate(() => (window.__specs ?? []).at(-1)?.masterFx?.map((f) => f.kind ?? f.type) ?? (window.__specs ?? []).at(-1));
ok("motor krijgt tremolo en autofilter", JSON.stringify(fxs).includes("tremolo") && JSON.stringify(fxs).includes("autofilter"), JSON.stringify(fxs).slice(0, 200));
await b.close();
console.log(fails ? `\n${fails} fout(en)` : "\nTremolo en auto filter: alles goed");
process.exit(fails ? 1 : 0);
