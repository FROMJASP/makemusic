// Toonhoogte per noot (stap 2 van docs/pitchcorrect.md). Met een nagebootste motor: Edit pitch… in het regionmenu meet
// (engine_take_pitch geeft drie noten, de tweede 30 cent te hoog met vibrato), het venster toont de noten, Snap en
// Straighten, Apply laat de motor de region uitrekenen (engine_edit_take met pitchCurve) en de region speelt de nieuwe
// take; één undo zet hem terug. Zonder geluid.
// node .qa-out/site/pitchedit.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/pitchedit.jpg)
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const SR0 = 48000, n = SR0 * 4, w = Buffer.alloc(44 + n * 2);
w.write("RIFF", 0); w.writeUInt32LE(36 + n * 2, 4); w.write("WAVE", 8); w.write("fmt ", 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
w.writeUInt32LE(SR0, 24); w.writeUInt32LE(SR0 * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write("data", 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR0) * 9000), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "rfx-")), "Take.wav"); writeFileSync(f, w);
await ctx.addInitScript(() => {
  try { localStorage.setItem("ohmydaw-dev-engine", "new"); } catch {}
  const SR = 48000;
  window.__calls = [];
  window.__specs = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  let playing = false;
  // Een kleine wav als antwoord van de motor: 8 bytes (monsters, kanalen), dan het bestand.
  const wav = (frames) => {
    const b = new ArrayBuffer(8 + 44 + frames * 4);
    const v = new DataView(b);
    v.setUint32(0, frames, true); v.setUint32(4, 2, true);
    const o = 8, put = (s, at) => [...s].forEach((c, i) => v.setUint8(o + at + i, c.charCodeAt(0)));
    put("RIFF", 0); v.setUint32(o + 4, 36 + frames * 4, true); put("WAVE", 8); put("fmt ", 12); v.setUint32(o + 16, 16, true); v.setUint16(o + 20, 1, true); v.setUint16(o + 22, 2, true);
    v.setUint32(o + 24, SR, true); v.setUint32(o + 28, SR * 4, true); v.setUint16(o + 32, 4, true); v.setUint16(o + 34, 16, true); put("data", 36); v.setUint32(o + 40, frames * 4, true);
    return b;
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
        case "engine_set_arrangement": window.__specs.push(args.spec); return null;
        case "engine_render_take": return wav(args.keep ?? args.frames ?? 1000);
        case "engine_edit_take": return wav(Math.max(1, args.to - args.from));
        case "engine_take_pitch": {
          // 8 ms per stap: 60 stappen A (69), 10 zonder, 60 stappen B (71,3) met vibrato, 10 zonder, 60 stappen D (74).
          const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
          const v = [];
          for (let i = 0; i < 60; i++) v.push(hz(69));
          for (let i = 0; i < 10; i++) v.push(0);
          for (let i = 0; i < 60; i++) v.push(hz(71.3 + 0.3 * Math.sin(i / 3)));
          for (let i = 0; i < 10; i++) v.push(0);
          for (let i = 0; i < 60; i++) v.push(hz(74));
          return new Float32Array([0.008, ...v]).buffer;
        }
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
const mod = process.platform === "darwin" ? "Meta" : "Control";
const settle = (ms = 400) => p.waitForTimeout(ms);
await p.locator(".lane.trk[data-track]:not(.special) .hd").first().click();
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
await p.waitForTimeout(2500);
const rg = p.locator(".lane.trk[data-track]:not(.special) > .tl .clip.rg").first();
ok("region er", (await rg.count()) === 1);
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};
const takeOf = async () => Object.values((await saved()).regions ?? {}).flat()[0]?.takeId;
const t0 = await takeOf();
const box = await rg.boundingBox();
await p.mouse.click(box.x + 30, box.y + box.height - 8, { button: "right" });
await settle();
await p.locator(".ctxmenu button", { hasText: /^Edit pitch/ }).click();
await settle(800);
const win = p.locator(".pitchwin");
ok("venster open", (await win.count()) === 1);
ok("drie noten", /3 notes/.test(await win.innerText()), (await win.innerText()).slice(0, 120));
const apply = win.locator("button", { hasText: /^Apply$/ });
ok("Apply uit zonder bewerking", await apply.isDisabled());
await win.locator("button", { hasText: /^Snap$/ }).click();
await win.locator('input[type="range"]').fill("80");
await settle();
ok("Apply aan", !(await apply.isDisabled()));
if (process.env.DEVLOG) await win.screenshot({ path: "public/devlog/pitchedit.jpg", quality: 85 });
await apply.click();
await p.waitForTimeout(2500);
const edits = await p.evaluate(() => window.__calls.filter(([c]) => c === "engine_edit_take").map(([, a]) => a.ops));
const op = edits[0]?.[0];
ok("motor kreeg een kromme", op?.type === "pitchCurve" && op.ratios.length === 200 && Math.abs(op.hop - 0.008) < 1e-6, JSON.stringify(op && { type: op.type, n: op.ratios.length, hop: op.hop }));
// De tweede noot (stap 70 tot 130) 30 cent omlaag: verhouding onder 1; de eerste (al op A) 1.
ok("tweede noot omlaag, eerste blijft", op && op.ratios[100] < 0.99 && Math.abs(op.ratios[30] - 1) < 1e-6, op && `${op.ratios[30]} ${op.ratios[100]}`);
ok("venster dicht", (await win.count()) === 0);
const t1 = await takeOf();
ok("region speelt de nieuwe take", !!t1 && t1 !== t0);
await p.keyboard.press(`${mod}+z`);
await settle(1200);
ok("undo", (await takeOf()) === t0);
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
