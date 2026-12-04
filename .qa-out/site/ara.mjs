// ARA (docs/ara.md): met een nagebootste motor. Een region openen in een ARA-plug-in (regionmenu "Edit in ...") zet de
// plug-in als eerste insert; de motor krijgt het spoor zonder eigen regions en het model op de plug-in; het venster gaat
// open op die region; een verschoven region stuurt een nieuw model; een bewerking in de plug-in (Dirty) haalt het archief
// het project in. Zonder geluid.
// node .qa-out/site/ara.mjs [basis-url]   DEVLOG=1 maakt public/devlog/ara.jpg
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const SR0 = 48000, n = SR0 * 4, w = Buffer.alloc(44 + n * 2);
w.write("RIFF", 0); w.writeUInt32LE(36 + n * 2, 4); w.write("WAVE", 8); w.write("fmt ", 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
w.writeUInt32LE(SR0, 24); w.writeUInt32LE(SR0 * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write("data", 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR0) * 9000), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "ara-")), "Vocal.wav"); writeFileSync(f, w);
await ctx.addInitScript(() => {
  localStorage.setItem("ohmydaw-dev-engine", "new");
  const SR = 48000;
  window.__calls = [];
  window.__specs = [];
  window.__dirty = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  let playing = false;
  const ARA = { format: "clap", path: "/Library/Audio/Plug-Ins/CLAP/ARATestPlugIn.clap", id: "org.ara-audio.examples.testplugin.clap", name: "ARATestPlugIn", vendor: "ARA SDK Examples", version: "2.3", features: ["audio-effect", "ara:supported"] };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
      if (cmd.startsWith("engine_") || cmd.startsWith("plugins_")) window.__calls.push([cmd, args]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info;
        case "engine_set_arrangement": window.__specs.push(args.spec); return null;
        case "plugins_scan": return { plugins: [ARA], failed: [] };
        case "plugins_scan_progress": return { done: 1, total: 1, current: "" };
        case "engine_plugin_status": {
          const ids = (window.__specs.at(-1)?.tracks ?? []).flatMap((t) => (t.inserts ?? []).filter((x) => x.plugin).map((x) => x.id));
          const dirty = window.__dirty.splice(0);
          return { plugins: ids.map((id) => ({ id, name: "ARATestPlugIn", latency: 0, error: null })), dirty, crashed: false, restarted: false };
        }
        case "engine_plugin_state": return "U1RBVEU=";
        case "engine_ara_archive": return "QVJDSElWRQ==";
        case "engine_play_range": playing = true; return null;
        case "engine_stop": playing = false; return null;
        case "engine_missing_samples": return [];
        case "engine_status_bin": throw new Error("command not found");
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing, frame: 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 0, inputLatencyMs: 0, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        default: return null;
      }
    },
  };
});
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);
await p.locator(".lane.trk[data-track]:not(.special) .hd").first().click();
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
await p.waitForTimeout(2500);
const rg = p.locator(".lane.trk[data-track]:not(.special) > .tl .clip.rg").first();
ok("region er", (await rg.count()) === 1);
// De plug-inlijst laten zoeken (de kiezer doet dat anders bij openen).
await p.evaluate(() => window.__calls.length = 0);
const box = await rg.boundingBox();
await p.mouse.click(box.x + 30, box.y + box.height - 8, { button: "right" });
await p.waitForTimeout(500);
let menu = (await p.locator(".ctxmenu").allInnerTexts()).join(" ");
if (!/Edit in ARATestPlugIn/.test(menu)) {
  // De lijst was er nog niet: menu dicht, wachten op het zoeken, opnieuw.
  await p.keyboard.press("Escape");
  await p.waitForTimeout(1500);
  await p.mouse.click(box.x + 30, box.y + box.height - 8, { button: "right" });
  await p.waitForTimeout(500);
  menu = (await p.locator(".ctxmenu").allInnerTexts()).join(" ");
}
ok("regionmenu heeft Edit in ARATestPlugIn", /Edit in ARATestPlugIn/.test(menu), menu.slice(0, 200));
await p.locator(".ctxmenu button", { hasText: "Edit in ARATestPlugIn" }).first().click();
await p.waitForTimeout(2500);
const spec = await p.evaluate(() => window.__specs.at(-1));
const tr = spec?.tracks?.find((t) => (t.inserts ?? []).some((x) => x.plugin?.ara));
ok("ARA-plug-in als eerste insert met model", !!tr && tr.inserts[0].plugin?.ara?.model?.regions?.length === 1, JSON.stringify(tr?.inserts?.[0]?.plugin?.ara?.model)?.slice(0, 200));
ok("het spoor speelt zijn regions niet zelf", tr?.regions?.length === 0);
const model = tr?.inserts[0].plugin.ara.model;
ok("bron is de take, regio in seconden", model?.sources?.length === 1 && model.regions[0].source === model.sources[0].id && model.regions[0].duration > 3.9);
const calls = await p.evaluate(() => window.__calls.map(([c, a]) => [c, a]));
ok("venster open", calls.some(([c, a]) => c === "engine_plugin_editor" && a.open), "");
ok("region getoond in de plug-in", calls.some(([c, a]) => c === "engine_ara_select" && a.region === model?.regions?.[0]?.id), "");
// Verschuiven (Alt+pijl, nudge): een nieuw model met een andere start.
await rg.click({ position: { x: 30, y: box.height - 8 } });
const before = model?.regions?.[0]?.start;
await p.keyboard.press("Alt+ArrowRight");
await p.waitForTimeout(1500);
const after = await p.evaluate(() => window.__specs.at(-1).tracks.flatMap((t) => t.inserts ?? []).find((x) => x.plugin?.ara)?.plugin.ara.model.regions[0].start);
ok("verschoven region: nieuw model", typeof after === "number" && after !== before, `${before} -> ${after}`);
// De plug-in meldt een bewerking: het archief gaat het project in.
const fxId = tr?.inserts[0].id;
await p.evaluate((id) => window.__dirty.push(id), fxId);
await p.waitForTimeout(2500);
const id = p.url().split("/").pop().split("?")[0];
const saved = await p.evaluate((id) => new Promise((res) => {
  const rq = indexedDB.open("makemusic");
  rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
}), id);
const eff = saved?.tracks?.flatMap((t) => t.inserts ?? []).find((x) => x.id === fxId);
ok("archief in het project", eff?.ara?.archive === "QVJDSElWRQ==", JSON.stringify(eff?.ara));
// Bij het volgende afspelen gaat het archief mee (na een herstart van de motor laadt de plug-in zo zijn bewerkingen).
await p.keyboard.press("Space");
await p.waitForTimeout(1500);
const last = await p.evaluate(() => window.__specs.at(-1).tracks.flatMap((t) => t.inserts ?? []).find((x) => x.plugin?.ara)?.plugin.ara.archive);
ok("archief gaat mee naar de motor", last === "QVJDSElWRQ==", String(last));
await p.keyboard.press("Space");
await p.waitForTimeout(500);
if (process.env.DEVLOG) {
  await p.mouse.click(box.x + 30, box.y + box.height - 8, { button: "right" });
  await p.waitForTimeout(400);
  await p.screenshot({ path: "public/devlog/ara.jpg", quality: 82, clip: { x: 0, y: 0, width: 1100, height: 560 } });
  await p.keyboard.press("Escape");
}
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
