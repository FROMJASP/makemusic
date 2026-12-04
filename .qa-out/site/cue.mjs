// Cue-mixen (docs/cue.md), headless met een nagebootste app met een kaart van 8 uitgangen: het uitgangsvak van een
// strook kiest een uitgangspaar, een send kan naar een uitgangspaar (pre fader), de motor krijgt `out` en de send, en
// meeluisteren gaat mee naar de cue. DEVLOG=1 bewaart het beeld voor de devlog.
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
  const info = () => ({ sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 8, inputName: "Fake", outputName: "Fake 8", lowLatency: false, lowLatencyRefused: false });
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
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake 8", inputChannels: 2, outputChannels: 8, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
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

await p.locator(".views.seg .b", { hasText: "Mix" }).click();
await p.waitForTimeout(600);
const strip = p.locator(".mixer:not(.inspector) .strip:not(.master)").filter({ has: p.locator(".slot.fx.add") }).first();

// De send naar 3-4: het sendmenu toont de uitgangsparen.
await strip.locator(".sec.snd .slot.fx.add").first().click();
const sendItems = await p.locator(".ctxmenu button").allInnerTexts();
ok("sendmenu heeft de uitgangsparen", ["Out 3-4", "Out 5-6", "Out 7-8"].every((x) => sendItems.some((t) => t.trim() === x)), JSON.stringify(sendItems));
await p.locator(".ctxmenu button", { hasText: /^Out 3-4$/ }).click();
await p.waitForTimeout(1200);
const snd = (await project())?.tracks?.[0]?.sends ?? [];
ok("send naar 3-4, pre fader", snd.length === 1 && snd[0].to === "out:2" && snd[0].pre === true, JSON.stringify(snd));
ok("send toont Out 3-4", (await strip.locator(".sec.snd").innerText()).includes("Out 3-4"));

// Het eerste spoor naar 5-6 via het uitgangsvak.
await strip.locator(".slot.outsel").click();
const outItems = await p.locator(".ctxmenu button").allInnerTexts();
ok("uitgangsmenu: master en paren", outItems.some((t) => t.replace("✓", "").trim() === "Master") && outItems.some((t) => t.trim() === "Out 5-6"), JSON.stringify(outItems));
await p.locator(".ctxmenu button", { hasText: /^Out 5-6$/ }).click();
await p.waitForTimeout(1200);
ok("spoor speelt in 5-6", (await project())?.tracks?.[0]?.output === 4);
ok("uitgangsvak toont Out 5-6", (await strip.locator(".slot.outsel").innerText()).trim() === "Out 5-6");
if (process.env.DEVLOG) {
  const sb = await strip.boundingBox();
  await p.screenshot({ path: "public/devlog/cue.jpg", quality: 85, clip: { x: Math.max(0, sb.x - 20), y: Math.max(0, sb.y), width: Math.min(560, 1440 - sb.x + 20), height: Math.min(860 - sb.y, sb.height) } });
}

// Meeluisteren (I): de motor krijgt de cue erbij.
await strip.locator("button.b.inp").first().click();
await p.waitForTimeout(800);
const mon = await p.evaluate(() => JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_monitors").pop()?.[1] ?? "null"));
const m0 = mon?.list?.[0];
ok("meeluisteren in 5-6 en 3-4, niet in de master", m0?.main === false && JSON.stringify(m0?.cues?.map((c) => c.ch)) === "[4,2]", JSON.stringify(m0));

// Afspelen: de spec heeft out en de send.
await p.keyboard.press("Space");
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(400);
const spec = await p.evaluate(() => JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_arrangement").pop()?.[1] ?? "null")?.spec);
const t0 = spec?.tracks?.[0];
ok("motor: out 4 en de send naar out:2", t0?.out === 4 && t0?.sends?.some((x) => x.to === "out:2" && x.pre), JSON.stringify({ out: t0?.out, sends: t0?.sends }));

// Terug naar de master.
await strip.locator(".slot.outsel").click();
await p.locator(".ctxmenu button", { hasText: /^Master$/ }).click();
await p.waitForTimeout(1200);
ok("terug naar de master", !("output" in ((await project())?.tracks?.[0] ?? {})));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} mislukt` : "\nAlles goed");
process.exit(fails ? 1 : 0);
