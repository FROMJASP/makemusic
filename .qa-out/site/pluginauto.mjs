// Automation van plug-ins van anderen (stap 4b, docs/automation-modes.md), headless met een nagebootste app: de baankeuze
// toont de parameters die de host meldt, een punt gaat als `auto` naar de motor, en in Touch maken aanrakingen in het
// venster van de plug-in tijdens het afspelen een lijn. DEVLOG=1 bewaart het beeld voor de devlog.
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
          { format: "clap", path: "/x/Surge XT Effects.clap", id: "org.surge-synth-team.surge-xt-fx", name: "Surge XT Effects", vendor: "Surge Synth Team", version: "1.3.4", features: ["audio-effect"] },
        ], failed: [] };
        case "engine_plugin_status": {
          const ids = [...new Set(log.filter((c) => c[0] === "engine_set_arrangement").flatMap((c) => [...c[1].matchAll(/"id":"([0-9a-f-]{36})","type":"plugin"/g)].map((m) => m[1])))];
          window.__pluginIds = ids;
          return { plugins: ids.map((id) => ({ id, name: "Surge XT Effects", latency: 0, error: null })), dirty: [], crashed: false, restarted: false };
        }
        case "engine_plugin_params": return [
          { id: 3, name: "Mix", def: 1, value: 1, steps: 0 },
          { id: 12, name: "Feedback", def: 0.5, value: 0.4, steps: 0 },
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

// De plug-in op het eerste spoor, via Mix.
await p.locator(".views.seg .b", { hasText: "Mix" }).click();
await p.waitForTimeout(500);
const strip = p.locator(".mixer:not(.inspector) .strip:not(.master)").filter({ has: p.locator(".slot.fx.add") }).first();
await strip.locator(".slot.fx.add").first().click();
await p.locator(".ctxmenu button", { hasText: /^Plugins…/ }).click();
await p.waitForSelector(".plugpick .pp-row", { timeout: 5000 });
await p.locator(".plugpick .pp-row", { hasText: "Surge XT Effects" }).first().click();
await p.waitForTimeout(2500);
await p.keyboard.press("Escape");
await p.evaluate(() => window.__calls.some((c) => c[0] === "engine_plugin_editor") && null);
await p.locator(".views.seg .b", { hasText: "Edit" }).click();
await p.waitForTimeout(800);
ok("parameters gevraagd", await p.evaluate(() => window.__calls.some((c) => c[0] === "engine_plugin_params")));

// Automation tonen en Feedback kiezen.
const head = p.locator(".lane.trk[data-track]:not(.masterlane) > .hd").first();
const lane = p.locator(".lane.trk.autolane").first();
const hb = await head.boundingBox();
await p.mouse.click(hb.x + 8, hb.y + hb.height - 4, { button: "right" });
await p.locator(".ctxmenu button", { hasText: "Show automation" }).click();
await p.waitForTimeout(300);
const box = await lane.locator(".autobox svg").first().boundingBox();
await p.mouse.click(box.x + 300, box.y + box.height / 2, { button: "right" });
const labels = await p.locator(".ctxmenu button").allInnerTexts();
ok("baankeuze toont de parameters van de plug-in", labels.some((t) => t.includes("Surge XT Effects: Feedback")) && labels.some((t) => t.includes("Surge XT Effects: Mix")), JSON.stringify(labels.filter((t) => t.includes("Surge"))));
await p.locator(".ctxmenu button", { hasText: "Surge XT Effects: Feedback" }).click();
await p.waitForTimeout(300);
ok("baan heet naar de parameter", (await lane.locator(".autoname").innerText()).includes("Feedback"));

const projectLanes = () => p.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data?.tracks?.[0]?.automation ?? null;
});
// Een punt: gaat als auto van de insert naar de motor, met het parameter-id als sleutel.
await p.mouse.click(box.x + 72 * 2 + 10, box.y + box.height * 0.25);
await p.waitForTimeout(1500);
const auto = async () => p.evaluate(() => {
  const spec = JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_arrangement").pop()[1]).spec;
  return spec.tracks.flatMap((t) => t.inserts ?? []).find((f) => f.type === "plugin")?.auto ?? null;
});
const pt = (await projectLanes())?.[`fx:${await p.evaluate(() => window.__pluginIds[0])}:12`] ?? [];
ok("punt in het project, 0..1", pt.length === 1 && pt[0].v > 0.6 && pt[0].v < 0.9, JSON.stringify(pt));
if (process.env.DEVLOG) {
  await p.mouse.click(box.x + 72 * 6 + 10, box.y + box.height * 0.7);
  await p.waitForTimeout(800);
}

// Touch, afspelen, en de gebruiker draait in het venster van de plug-in aan Mix (id 3).
await lane.locator("button.am").click().catch(async () => {
  await p.mouse.click(hb.x + 8, hb.y + hb.height - 4, { button: "right" });
});
await p.locator(".ctxmenu .choice button", { hasText: /^Touch$/ }).first().click();
await p.waitForTimeout(300);
await p.mouse.click(700, 120);
await p.keyboard.press("Space");
await p.waitForTimeout(500);
const fx = await p.evaluate(() => window.__pluginIds[0]);
await p.evaluate((id) => window.__touches.push({ id, param: 3, value: 1, phase: 1 }), fx);
for (let i = 1; i <= 15; i++) {
  await p.evaluate(([id, v]) => window.__touches.push({ id, param: 3, value: v, phase: 0 }), [fx, 1 - i * 0.04]);
  await p.waitForTimeout(60);
}
await p.evaluate((id) => window.__touches.push({ id, param: 3, value: 0.4, phase: 2 }), fx);
await p.waitForTimeout(400);
await p.keyboard.press("Space");
await p.waitForTimeout(1500);
const lanes = await projectLanes();
const mix = lanes?.[`fx:${fx}:3`] ?? [];
ok("aanraken in het plug-in-venster schreef een lijn", mix.length >= 2 && Math.min(...mix.map((x) => x.v)) < 0.6, JSON.stringify(mix).slice(0, 200));
const a2 = await auto();
ok("beide lijnen gaan naar de motor, onder hun id", (a2?.["3"]?.length ?? 0) >= 2 && a2?.["12"]?.length >= 1, Object.keys(a2 ?? {}).join(","));
if (process.env.DEVLOG) {
  await p.locator(".lane.trk.autolane").first().scrollIntoViewIfNeeded();
  const lb = await p.locator(".lane.trk.autolane").first().boundingBox();
  await p.screenshot({ path: "public/devlog/pluginauto.jpg", quality: 85, clip: { x: 0, y: Math.max(0, lb.y - 160), width: 1440, height: 300 } });
}
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} mislukt` : "\nAlles goed");
process.exit(fails ? 1 : 0);
