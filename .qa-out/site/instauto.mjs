// Automation van een instrument-plug-in (docs/automation-modes.md, app 0.191.0), headless met een nagebootste app: de
// baankeuze toont zijn parameters (de host meldt ze onder "inst:<spoor>"), een punt gaat als `auto` van het instrument
// naar de motor, en een aanraking in zijn venster schrijft in Touch een lijn. DEVLOG=1 maakt public/devlog/instauto.jpg.
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-plugins"); localStorage.setItem("ohmydaw-dev-engine", "new"); });
if (!(await p.getByRole("button", { name: /create/i }).count())) await p.locator(".pj-btn.primary").click();
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.waitForTimeout(800);
await ctx.addInitScript(() => {
  const SR = 48000;
  const log = (window.__calls = []);
  window.__touches = [];
  let t0 = 0;
  let playing = false;
  const info = () => ({ sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake", lowLatency: false, lowLatencyRefused: false });
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      if (cmd !== "engine_plugin_touches" && cmd !== "engine_status") log.push([cmd, args && !(args instanceof Uint8Array) ? JSON.stringify(args) : ""]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info();
        case "engine_missing_samples": return [];
        case "engine_play_range": playing = true; t0 = performance.now(); return null;
        case "engine_stop": playing = false; return null;
        case "engine_status_bin": throw new Error("command not found");
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing, frame: playing ? Math.round(((performance.now() - t0) / 1000) * SR) : 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 6, inputLatencyMs: 6, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        case "plugins_scan": return { plugins: [
          { format: "clap", path: "/x/Surge XT.clap", id: "org.surge-synth-team.surge-xt", name: "Surge XT", vendor: "Surge Synth Team", version: "1.3.4", features: ["instrument"] },
        ], failed: [] };
        case "engine_plugin_status": {
          const last = log.filter((c) => c[0] === "engine_set_arrangement").pop();
          const ids = last ? JSON.parse(last[1]).spec.tracks.filter((t) => t.instrument?.type === "plugin").map((t) => `inst:${t.id}`) : [];
          window.__pluginIds = ids;
          return { plugins: ids.map((id) => ({ id, name: "Surge XT", latency: 0, error: null })), dirty: [], crashed: false, restarted: false };
        }
        case "engine_plugin_params": return [
          { id: 3, name: "Volume", def: 1, value: 1, steps: 0 },
          { id: 12, name: "Cutoff", def: 0.5, value: 0.4, steps: 0 },
        ];
        case "engine_plugin_touches": return window.__touches.splice(0);
        case "engine_plugin_state": return null;
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);

// Surge XT als instrument op het eerste spoor: rechtsklik op de kop > Instrument… > Instrument plug-ins…
const head = p.locator(".lane.trk[data-track]:not(.masterlane) > .hd").first();
const hb = await head.boundingBox();
await p.mouse.click(hb.x + 8, hb.y + hb.height - 4, { button: "right" });
await p.locator(".ctxmenu button", { hasText: /^Instrument…/ }).first().click();
await p.waitForTimeout(300);
await p.locator(".ctxmenu button", { hasText: /^Instrument plug-ins…/ }).click();
await p.waitForSelector(".plugpick .pp-row", { timeout: 5000 });
await p.locator(".plugpick .pp-row", { hasText: "Surge XT" }).first().click();
await p.waitForTimeout(2500);
await p.keyboard.press("Escape");
const inst = await p.evaluate(() => window.__pluginIds[0] ?? null);
ok("instrument geladen als inst:<spoor>", !!inst && inst.startsWith("inst:"), inst);
ok("parameters gevraagd voor het instrument", await p.evaluate((id) => window.__calls.some((c) => c[0] === "engine_plugin_params" && c[1].includes(id)), inst));

const hb2 = await head.boundingBox();
await p.mouse.click(hb2.x + 8, hb2.y + hb2.height - 4, { button: "right" });
await p.locator(".ctxmenu button", { hasText: "Show automation" }).click();
await p.waitForTimeout(300);
const lane = p.locator(".lane.trk.autolane").first();
const box = await lane.locator(".autobox svg").first().boundingBox();
await p.mouse.click(box.x + 300, box.y + box.height / 2, { button: "right" });
const labels = await p.locator(".ctxmenu button").allInnerTexts();
ok("baankeuze toont de parameters van het instrument", labels.some((t) => t.includes("Surge XT: Cutoff")) && labels.some((t) => t.includes("Surge XT: Volume")), JSON.stringify(labels.filter((t) => t.includes("Surge"))));
await p.locator(".ctxmenu button", { hasText: "Surge XT: Cutoff" }).click();
await p.waitForTimeout(300);
ok("baan heet naar de parameter", (await lane.locator(".autoname").innerText()).includes("Cutoff"));

const projectLanes = () => p.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data?.tracks?.[0]?.automation ?? null;
});
const instAuto = () => p.evaluate(() => {
  const spec = JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_arrangement").pop()[1]).spec;
  return spec.tracks.find((t) => t.instrument?.type === "plugin")?.instrument.auto ?? null;
});
await p.mouse.click(box.x + 72 * 2 + 10, box.y + box.height * 0.25);
await p.waitForTimeout(1500);
const pt = (await projectLanes())?.["fx:inst:12"] ?? [];
ok("punt in het project als fx:inst:12, 0..1", pt.length === 1 && pt[0].v > 0.6 && pt[0].v < 0.9, JSON.stringify(pt));
if (process.env.DEVLOG) {
  await p.mouse.click(box.x + 72 * 6 + 10, box.y + box.height * 0.7);
  await p.waitForTimeout(800);
}

// Touch en afspelen; de gebruiker draait in het venster van het instrument aan Volume (id 3).
await lane.locator("button.am").click();
await p.locator(".ctxmenu .choice button", { hasText: /^Touch$/ }).first().click();
await p.waitForTimeout(300);
await p.mouse.click(700, 120);
await p.keyboard.press("Space");
await p.waitForTimeout(500);
await p.evaluate((id) => window.__touches.push({ id, param: 3, value: 1, phase: 1 }), inst);
for (let i = 1; i <= 15; i++) {
  await p.evaluate(([id, v]) => window.__touches.push({ id, param: 3, value: v, phase: 0 }), [inst, 1 - i * 0.04]);
  await p.waitForTimeout(60);
}
await p.evaluate((id) => window.__touches.push({ id, param: 3, value: 0.4, phase: 2 }), inst);
await p.waitForTimeout(400);
await p.keyboard.press("Space");
await p.waitForTimeout(1500);
const vol = (await projectLanes())?.["fx:inst:3"] ?? [];
ok("aanraken in het instrumentvenster schreef een lijn", vol.length >= 2 && Math.min(...vol.map((x) => x.v)) < 0.6, JSON.stringify(vol).slice(0, 200));
const a2 = await instAuto();
// Het arrangement gaat bij Play naar de motor (stilstaand rekent de studio het pas dan).
ok("beide lijnen gaan met het instrument naar de motor, onder hun id", (a2?.["3"]?.length ?? 0) >= 2 && a2?.["12"]?.length >= 1 && Math.abs(a2["12"][0][1] - pt[0]?.v) < 1e-9, JSON.stringify(a2?.["12"]));
if (process.env.DEVLOG) {
  await lane.scrollIntoViewIfNeeded();
  const lb = await lane.boundingBox();
  await p.screenshot({ path: "public/devlog/instauto.jpg", quality: 85, clip: { x: 0, y: Math.max(0, lb.y - 160), width: 1440, height: 300 } });
}
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} mislukt` : "\nAlles goed");
process.exit(fails ? 1 : 0);
