// Sampler: overvloeien tussen aanslaglagen en round robin (docs/sampler.md). Vier samples, Map keys en Layer velocity,
// dan RR aan en X-fade 24; project en motor krijgen beide; RR weer uit haalt het veld weg.
// node .qa-out/site/samplerrr.mjs [basis-url]   DEVLOG=1 maakt public/devlog/sampler-rr.jpg
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
await ctx.addInitScript(() => {
  const SR = 48000;
  window.__specs = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  let playing = false;
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info;
        case "engine_set_arrangement": window.__specs.push(args.spec); return null;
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
// Een wav maken (toon met een eigen frequentie), als File.
await p.evaluate(() => {
  window.__wav = (name, f) => {
    const sr = 48000, n = sr / 2;
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const put = (s, at) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    put("RIFF", 0); v.setUint32(4, 36 + n * 2, true); put("WAVE", 8); put("fmt ", 12); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put("data", 36); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((i * f * 2 * Math.PI) / sr) * 8000 * Math.exp(-i / 9000)), true);
    return new File([buf], name, { type: "audio/wav" });
  };
  const dt = new DataTransfer();
  dt.items.add(window.__wav("Piano C3.wav", 130.8));
  const hd = document.querySelector(".lane.trk[data-track]:not(.special) .hd");
  hd.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
  hd.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
});
await p.waitForTimeout(2500);
ok("sampler-venster open", (await p.locator(".smpwin").count()) === 1);
ok("één zone, root C3 uit de naam", JSON.stringify(await p.locator(".smpwin .smpzones button[data-zone]").allInnerTexts()) === '["C3"]');
// Drie bestanden tegelijk op het venster.
await p.evaluate(() => {
  const dt = new DataTransfer();
  dt.items.add(window.__wav("Piano C4.wav", 261.6));
  dt.items.add(window.__wav("Piano E4.wav", 329.6));
  dt.items.add(window.__wav("Piano C4 hard.wav", 261.6));
  const w = document.querySelector(".smpwin");
  w.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
  window.__drop = () => w.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
});
await p.waitForTimeout(200);
ok("venster licht op bij slepen", (await p.locator(".smpwin.dropover").count()) === 1);
await p.evaluate(() => window.__drop());
await p.waitForTimeout(3000);
const tabs = async () => p.locator(".smpwin .smpzones button[data-zone]").allInnerTexts();
ok("vier zones met hun root", JSON.stringify(await tabs()) === JSON.stringify(["C3", "C4", "E4", "C4"]), JSON.stringify(await tabs()));
ok("kaart met vier vakken", (await p.locator(".smpwin .smpmap rect").count()) === 4);
await p.locator(".smpwin button[data-act=keys]").click();
await p.waitForTimeout(200);
await p.locator(".smpwin button[data-act=vel]").click();
await p.waitForTimeout(300);
const instNow = async () => p.evaluate(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("makemusic"); q.onsuccess = () => r(q.result); });
  const all = await new Promise((r) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => r(q.result); });
  return all.map((x) => x.data?.tracks?.find((t) => t.instrument?.type === "sampler")?.instrument).find(Boolean);
});
await p.waitForTimeout(1200);
let inst = await instNow();
// Met de hand: roots 48, 60, 64. C3 0-54, C4 55-62 (twee lagen 0-64 en 65-127), E4 63-127.
ok("rr knop zonder stand", (await p.locator(".smpwin button[data-act=rr].on").count()) === 0);
await p.locator(".smpwin button[data-act=rr]").click();
await p.waitForTimeout(200);
await p.locator(".smpwin input[data-act=vfade]").fill("24");
await p.waitForTimeout(1500);
inst = await instNow();
ok("project: rr en overvloeien", inst?.roundRobin === true && inst?.velFade === 24, JSON.stringify([inst?.roundRobin, inst?.velFade]));
ok("rr knop licht op", (await p.locator(".smpwin button[data-act=rr].on").count()) === 1);
if (process.env.DEVLOG) await p.locator(".smpwin").screenshot({ path: "public/devlog/sampler-rr.jpg", quality: 85 });
await p.mouse.click(700, 650);
await p.keyboard.press("Space");
await p.waitForTimeout(1500);
const spec = await p.evaluate(() => window.__specs.at(-1)?.tracks?.map((t) => t.instrument).find((i) => i?.type === "sampler"));
ok("motor krijgt rr en overvloeien", spec?.roundRobin === true && spec?.velFade === 24, JSON.stringify([spec?.roundRobin, spec?.velFade]));
await p.keyboard.press("Space");
await p.waitForTimeout(300);
await p.locator(".smpwin button[data-act=rr]").click();
await p.locator(".smpwin input[data-act=vfade]").fill("0");
await p.waitForTimeout(1500);
inst = await instNow();
ok("uit: velden weg", !("roundRobin" in inst) && !("velFade" in inst), JSON.stringify(Object.keys(inst)));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
