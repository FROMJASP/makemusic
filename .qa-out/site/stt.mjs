// Spraak naar tekst (docs/stt.md). Met nagebootste commando's: Transcribe in het regionmenu vraagt eerst om het model
// (stt_status niet klaar), toont de voortgang van het ophalen en het uitschrijven, en zet de zinnen in de notitie
// Transcript met een plek: het Notes-paneel gaat open. Een tweede keer vraagt niets meer. Zonder geluid.
// node .qa-out/site/stt.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/stt.jpg)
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
        case "stt_status": return { ready: !!window.__sttReady, bytes: 147951465 };
        case "stt_download": window.__dlAt = performance.now(); return null;
        case "stt_cancel": return null;
        case "stt_progress": {
          if (window.__dlAt && !window.__sttReady) {
            const f = Math.min(1, (performance.now() - window.__dlAt) / 1200);
            if (f >= 1) { window.__sttReady = true; return { phase: "done", done: 147951465, total: 147951465, percent: 0, error: "" }; }
            return { phase: "download", done: Math.round(f * 147951465), total: 147951465, percent: 0, error: "" };
          }
          return { phase: "transcribe", done: 0, total: 0, percent: 40, error: "" };
        }
        case "stt_transcribe":
          await new Promise((r) => setTimeout(r, 600));
          return [{ t0: 0, t1: 2.5, text: " Welkom bij de cursus stemacteren." }, { t0: 3, t1: 6, text: " Vandaag oefenen we een reclame voor koffie." }];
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
const box = await rg.boundingBox();
await p.mouse.click(box.x + 30, box.y + box.height - 8, { button: "right" });
await settle();
await p.locator(".ctxmenu button", { hasText: /^Transcribe$/ }).click();
await settle(400);
ok("vraagt om het model", /148 MB/.test(await p.locator(".ask").innerText()), (await p.locator(".ask").innerText().catch(() => "-")).slice(0, 120));
await p.locator(".ask button", { hasText: /^Download$/ }).click();
await p.waitForTimeout(500);
const bar = (await p.locator(".sttbox").innerText().catch(() => "")).replace(/\s+/g, " ");
ok("voortgang ophalen", /Downloading/.test(bar) && /MB/.test(bar), bar);
await p.waitForTimeout(2500);
ok("voortgang weg", (await p.locator(".sttover").count()) === 0);
const notes = p.locator('[data-panel="notes"]');
ok("Notes open", (await notes.count()) === 1);
const txt = (await notes.innerText()).replace(/\s+/g, " ");
ok("zinnen in Notes", /Welkom bij de cursus stemacteren\./.test(txt) && /reclame voor koffie/.test(txt), txt.slice(0, 200));
if (process.env.DEVLOG) await p.evaluate(() => document.querySelectorAll(".toasts button").forEach((x) => x.click()));
if (process.env.DEVLOG) await notes.screenshot({ path: "public/devlog/stt.jpg", quality: 85 });
const doc = (await saved()).notes?.find((n) => n.id === "transcript")?.doc;
ok("met plekken", (doc?.content ?? []).filter((b) => typeof b.attrs?.at === "number").length === 3, JSON.stringify((doc?.content ?? []).map((b) => b.attrs?.at)));
// Een tweede keer: geen vraag meer, de notitie groeit.
await p.mouse.click(box.x + 30, box.y + box.height - 8, { button: "right" });
await settle();
await p.locator(".ctxmenu button", { hasText: /^Transcribe$/ }).click();
await p.waitForTimeout(400);
ok("geen vraag de tweede keer", (await p.locator(".ask").count()) === 0);
await p.waitForTimeout(1500);
const doc2 = (await saved()).notes?.find((n) => n.id === "transcript")?.doc;
ok("aangevuld", (doc2?.content ?? []).length === 6, String((doc2?.content ?? []).length));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
