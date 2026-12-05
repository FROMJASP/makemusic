// Het stemapparaat in de balk en het zwevende venster (5-12-2026): de nagebootste motor geeft een snaar (zwakke
// grondtoon, boventonen) op window.__freq Hz. Het blok toont de noot zonder iets te openen, het venster is niet modaal.
// SHOT=<map> bewaart schermafdrukken. Geen geluid.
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
  window.__freq = 82.0;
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
          const F = window.__freq, A = [0.2, 1, 0.6, 0.4, 0.25];
          for (let i = 0; i < n; i++) { const t = (end - n + i) / SR; let v = 0; for (let h = 0; h < A.length; h++) v += A[h] * Math.sin(2 * Math.PI * F * (h + 1) * t + h); f[i] = F ? 0.15 * v : 0; }
          return out;
        }
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2500);
const shot = process.env.SHOT;
const ok = (c, m) => { console.log(c ? "OK  " : "FOUT", m); if (!c) fails++; };
const block = p.locator(".tnblock").first();
ok(await block.count(), "blok in de balk");
const note = async (sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, "");
await p.waitForFunction(() => document.querySelector(".tnblock .tn-l")?.textContent === "E", null, { timeout: 5000 }).catch(() => {});
ok((await note(".tnblock .tn-note")) === "E2", `blok toont E2 zonder te openen (${await note(".tnblock .tn-note")})`);
const c1 = Number(await block.getAttribute("data-cents"));
ok(c1 < -6 && c1 > -11, `82,0 Hz is ongeveer -8,5 cent (${c1})`);
ok(!(await block.evaluate((e) => e.classList.contains("intune"))), "niet groen");
if (shot) await p.locator(".tools").first().screenshot({ path: `${shot}/tuner-bar-flat.png` });
await block.click();
await p.waitForTimeout(600);
ok(await p.locator(".tunwin").count(), "klik opent het zwevende venster");
ok(!(await p.locator(".win-overlay").count()), "geen overlay: de rest blijft bedienbaar");
await p.locator(".tunwin .tn-tuning").click(); await p.locator(".ctxmenu, [role=listbox]").getByText("Standard", { exact: true }).first().click();
await p.waitForTimeout(400);
if (shot) await p.screenshot({ path: `${shot}/tuner-window-flat.png` });
await p.evaluate(() => (window.__freq = 82.4069));
await p.waitForFunction(() => document.querySelector(".tnblock")?.classList.contains("intune"), null, { timeout: 5000 }).catch(() => {});
ok(await block.evaluate((e) => e.classList.contains("intune")), `82,4069 Hz is gestemd: groen (${await block.getAttribute("data-cents")})`);
ok(await p.locator(".tn-strings span.lit").count() === 1, "de E-snaar licht op");
if (shot) { await p.locator(".tools").first().screenshot({ path: `${shot}/tuner-bar-ok.png` }); await p.screenshot({ path: `${shot}/tuner-window-ok.png` }); }
// Strobe
await p.locator(".tunwin .tn-seg button", { hasText: /^Strobe$/ }).click();
await p.evaluate(() => (window.__freq = 41.0));
await p.waitForTimeout(1500);
ok((await note(".tunwin .tn-note")) === "E1", `lage E van een bas: ${await note(".tunwin .tn-note")}`);
if (shot) await p.screenshot({ path: `${shot}/tuner-strobe.png` });
// Stilte: na een tijdje leeg.
await p.evaluate(() => (window.__freq = 0));
await p.waitForTimeout(1500);
ok(await block.evaluate((e) => e.classList.contains("idle")), "stilte: blok leeg");
// Esc sluit, het blok blijft luisteren.
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
ok(!(await p.locator(".tunwin").count()), "Esc sluit het venster");
await p.evaluate(() => (window.__freq = 110));
await p.waitForTimeout(1200);
ok((await note(".tnblock .tn-note")) === "A2", `blok hoort nog steeds (A2: ${await note(".tnblock .tn-note")})`);
// Rechtsklik: instellingen.
await block.click({ button: "right" });
await p.waitForTimeout(300);
ok(/Strobe/.test(await p.locator(".ctxmenu").innerText()), "rechtsklik: instellingen");
await p.keyboard.press("Escape");
console.log(fails ? `${fails} FOUT` : "stemapparaat in de balk: alles klopt");
await b.close();
process.exit(fails ? 1 : 0);
