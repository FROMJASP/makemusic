// Stemapparaat in de app via de motor (bugjacht 4-12-2026): de nagebootste motor geeft een A van
// 440 Hz op ingang 1; het stemapparaat moet A en ~440 Hz tonen, zonder getUserMedia (dat bestaat
// niet in WKWebView: hier weggehaald). Geen geluid.
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const p = await ctx.newPage();
let fails = 0;
p.on("pageerror", (e) => { console.log("FOUT pagina", e.message); fails++; });
await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/local/);
await ctx.addInitScript(() => {
  const SR = 48000;
  const calls = (window.__calls = []);
  try { Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true }); } catch {}
  const info = () => ({ sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" });
  let t0 = performance.now();
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      calls.push(cmd);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info();
        case "engine_missing_samples": return [];
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 6, inputLatencyMs: 6, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        case "engine_input_tap": {
          window.__tap = args;
          if (args.channel < 0) return new ArrayBuffer(4);
          const n = args.frames, out = new ArrayBuffer(4 + n * 4);
          new DataView(out).setUint32(0, SR, true);
          const f = new Float32Array(out, 4);
          const end = Math.floor(((performance.now() - t0) / 1000) * SR);
          for (let i = 0; i < n; i++) f[i] = 0.5 * Math.sin((2 * Math.PI * 440 * (end - n + i)) / SR);
          return out;
        }
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(1500);
await p.evaluate(() => window.dispatchEvent(new CustomEvent("studio:toggle", { detail: "tuner" })));
await p.waitForTimeout(800);
const tuner = p.locator(".win, .fxwin, [role=dialog]").filter({ hasText: /Hz|tuner|Tuner/ }).first();
// starten: de knop om te luisteren
const listen = p.getByRole("button", { name: /listen|start|microphone|luister/i }).first();
if (await listen.count()) await listen.click();
await p.waitForTimeout(2000);
const text = (await p.locator("body").innerText()).replace(/\s+/g, " ");
const hz = /4(39|40|41)\.\d\d Hz/.test(text);
console.log(hz ? "OK  " : "FOUT", "stemapparaat hoort ~440 Hz via de motor", (text.match(/\d+\.\d\d Hz/) ?? ["geen Hz"])[0]);
if (!hz) fails++;
const tap = await p.evaluate(() => window.__tap);
console.log("laatste tap", JSON.stringify(tap), "getUserMedia nergens nodig");
await p.screenshot({ path: ".qa-out/site/tunerengine.png" });
await b.close();
process.exit(fails ? 1 : 0);
