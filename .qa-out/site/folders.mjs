// Track folders (docs/folders.md), headless met een nagebootste app: twee sporen kiezen en Mod+Shift+G maakt een map,
// inklappen verbergt de leden, de map dempen dempt ze in de motor (geen bus: ze spelen in de master), en de map staat
// niet in de mixer. DEVLOG=1 bewaart het beeld voor de devlog.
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
await p.evaluate(() => localStorage.setItem("ohmydaw-dev-engine", "new"));
if (!(await p.getByRole("button", { name: /create/i }).count())) await p.locator(".pj-btn.primary").click();
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.waitForTimeout(800);
await ctx.addInitScript(() => {
  const SR = 48000;
  const log = (window.__calls = []);
  let t0 = 0;
  let playing = false;
  const info = () => ({ sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake", lowLatency: false, lowLatencyRefused: false });
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      if (cmd !== "engine_status") log.push([cmd, args && !(args instanceof Uint8Array) ? JSON.stringify(args) : ""]);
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
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);
const project = () => p.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data;
});
const mod = process.platform === "darwin" ? "Meta" : "Control";
const heads = () => p.locator(".lane.trk[data-track]:not(.masterlane):not(.special) > .hd");

// Twee sporen erbij (drie in totaal), de eerste twee kiezen en in een map zetten.
await p.mouse.click(700, 400);
await p.keyboard.press(`${mod}+Shift+N`);
await p.waitForTimeout(400);
await p.keyboard.press(`${mod}+Shift+N`);
await p.waitForTimeout(600);
await heads().nth(0).locator(".nm").click();
await heads().nth(1).locator(".nm").click({ modifiers: ["Shift"] });
await p.keyboard.press(`${mod}+Shift+G`);
await p.waitForTimeout(600);
await p.keyboard.press("Escape");
await p.waitForTimeout(1000);
let d = await project();
const folder = d.tracks.find((t) => t.kind === "folder");
const members = d.tracks.filter((t) => t.group === folder?.id).map((t) => t.name);
ok("map gemaakt met twee leden", !!folder && members.length === 2, JSON.stringify({ folder: folder?.name, members }));
const fhead = p.locator(`.lane.trk[data-track="${folder.id}"] > .hd`);
ok("mapkop: icoon, geen fader of pan", (await fhead.locator(".foldico").count()) === 1 && (await fhead.locator(".mfader, .knob").count()) === 0);

// De map dempen: in de motor zijn de leden stil, het derde spoor niet; niemand speelt in een bus.
await fhead.locator("button.b", { hasText: /^M$/ }).click();
await p.waitForTimeout(500);
await p.keyboard.press("Space");
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(400);
const spec = await p.evaluate(() => JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_arrangement").pop()?.[1] ?? "null")?.spec);
d = await project();
const memberIds = d.tracks.filter((t) => t.group === folder.id).map((t) => t.id);
const other = d.tracks.find((t) => !t.kind && !t.group);
const st = (id) => spec?.tracks?.find((t) => t.id === id);
ok("map gedempt: leden stil in de motor", memberIds.every((id) => st(id)?.audible === false) && st(other.id)?.audible === true, JSON.stringify(spec?.tracks?.map((t) => [t.id.slice(0, 4), t.audible, t.bus ?? null])));
ok("geen bus", memberIds.every((id) => !st(id)?.bus) && !st(folder.id)?.isBus);
await fhead.locator("button.b", { hasText: /^M$/ }).click();
await p.waitForTimeout(300);

if (process.env.DEVLOG) {
  const r = await p.locator(".edit").boundingBox();
  await p.screenshot({ path: "public/devlog/folders.jpg", quality: 85, clip: { x: r.x + r.width - 760, y: r.y, width: 760, height: 330 } });
}

// Inklappen: de leden verdwijnen uit Edit.
await fhead.locator("button.b.lanes").click();
await p.waitForTimeout(500);
const visible = await p.locator(".lane.trk[data-track]:not(.masterlane):not(.special)").count();
ok("ingeklapt: alleen de map en het derde spoor", visible === 2, String(visible));
await fhead.locator("button.b.lanes").click();

// De mixer: drie stroken (de leden en het derde spoor), geen strook voor de map.
await p.locator(".views.seg .b", { hasText: "Mix" }).click();
await p.waitForTimeout(600);
const names = await p.locator(".mixer:not(.inspector) .strip:not(.master) .plate").allInnerTexts();
ok("mixer zonder map", names.filter((n) => n !== "Click").length === 3 && !names.some((n) => n.includes(folder.name)), JSON.stringify(names));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} mislukt` : "\nAlles goed");
process.exit(fails ? 1 : 0);
