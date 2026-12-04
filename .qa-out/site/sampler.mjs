// Sampler (docs/sampler.md): een wav op een spoorkop laten vallen maakt het spoor een sampler en opent zijn venster;
// modus en ADSR veranderen het instrument; afspelen geeft de motor het instrument met de take. Nagebootste motor.
// node .qa-out/site/sampler.mjs [basis-url]   DEVLOG=1 maakt public/devlog/sampler.jpg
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
// Een wav (1 s, toon met tikken) als bestand op de kop van het eerste spoor laten vallen.
await p.evaluate(() => {
  const sr = 48000, n = sr;
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const put = (s, at) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  put("RIFF", 0); v.setUint32(4, 36 + n * 2, true); put("WAVE", 8); put("fmt ", 12); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put("data", 36); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i * 0.06) * 8000 * (i % 12000 < 3000 ? 1 : 0.2)), true);
  const dt = new DataTransfer();
  dt.items.add(new File([buf], "Pluck.wav", { type: "audio/wav" }));
  const hd = document.querySelector(".lane.trk[data-track]:not(.special) .hd");
  hd.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
  window.__drop = () => hd.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
});
await p.waitForTimeout(200);
ok("kop licht op bij slepen", (await p.locator(".hd.smpdrop").count()) === 1);
if (process.env.DEVLOG) await p.locator(".hd.smpdrop").screenshot({ path: "public/devlog/sampler-drop.jpg", quality: 85 });
await p.evaluate(() => window.__drop());
await p.waitForTimeout(2500);
ok("sampler-venster open", (await p.locator(".smpwin").count()) === 1);
ok("naam van de sample", /Pluck/.test(await p.locator(".smpwin .wt").innerText()));
ok("geen region op de baan", (await p.locator(".lane.trk[data-track]:not(.special) .clip.rg").count()) === 0);
await p.locator(".smpwin .seg button[data-mode=slice]").click();
await p.waitForTimeout(300);
ok("slice-stand", /slices from C2/.test(await p.locator(".smpwin").innerText()));
await p.locator(".smpwin .seg button[data-mode=classic]").click();
await p.waitForTimeout(300);
const a = p.locator(".smpwin .smpgrid input[type=range]").first();
await a.evaluate((el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, "250"); el.dispatchEvent(new Event("input", { bubbles: true })); });
await p.waitForTimeout(400);
if (process.env.DEVLOG) await p.locator(".smpwin").screenshot({ path: "public/devlog/sampler.jpg", quality: 85 });
// Afspelen: de motor krijgt het instrument.
await p.mouse.click(700, 600);
await p.keyboard.press("Space");
await p.waitForTimeout(1500);
const inst = await p.evaluate(() => window.__specs.at(-1)?.tracks?.map((t) => t.instrument).find((i) => i?.type === "sampler"));
ok("motor krijgt de sampler", !!inst && inst.mode === "classic" && Math.abs(inst.attack - 0.25) < 1e-9 && !!inst.takeId, JSON.stringify(inst));
await p.keyboard.press("Space");
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
