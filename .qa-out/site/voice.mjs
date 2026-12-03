// Stem headless: luidheidsmeter (uit in Default, aan in Voice-over), stemketen in het
// insertmenu, ruisonderdrukking leren uit het stilste stuk, export op -16 LUFS (gemeten
// in het bestand zelf), en de meter met een nagebootste motor.
// node .qa-out/site/voice.mjs [adres]
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measureLoudness } from "../../src/lib/loudness.ts";

const base = process.argv[2] ?? "http://localhost:4027";
// Een "stem": twee zinnen toon met ruis eronder, stukjes alleen ruis ertussen.
const wav = () => {
  const SR = 48000, n = SR * 6, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  let seed = 7;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const noise = (seed / 2 ** 32 - 0.5) * 0.01;
    const t = i / SR;
    const talk = (t > 0.8 && t < 2.6) || (t > 3.4 && t < 5.4) ? 0.25 * Math.sin(2 * Math.PI * 180 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t)) : 0;
    b.writeInt16LE(Math.round((talk + noise) * 32767), 44 + i * 2);
  }
  return b;
};
const dir = mkdtempSync(join(tmpdir(), "voice-"));
writeFileSync(join(dir, "Take 1.wav"), wav());

let bad = 0;
const ok = (m, c, extra = "") => { if (!c) bad++; console.log(`${c ? "OK  " : "FOUT"} ${m} ${extra}`); };
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.setItem("ohmydaw-workspace", "default"); });
await p.reload({ waitUntil: "networkidle" });
const nw = p.getByRole("button", { name: /new project/i }).first();
if (await nw.count()) await nw.click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important} .toasts{pointer-events:none!important}" });
await p.waitForTimeout(1500);
ok("Default: geen luidheidsmeter", (await p.locator(".tools .tloud").count()) === 0);

// Voice-over kiezen: de meter staat er.
await p.locator("button.m:has-text('View')").click();
await p.locator(".viewdrop button:has-text('Voice-over')").click();
await p.waitForTimeout(600);
ok("Voice-over: luidheidsmeter in de balk", (await p.locator(".tools .tloud").count()) === 1);
ok("meter: M S I TP", (await p.locator(".tools .tloud .lv i").allInnerTexts()).join(" ") === "M S I TP");
await p.locator(".tools").screenshot({ path: ".qa-out/site/voice-toolbar.png" });

// Geluid erin.
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles([join(dir, "Take 1.wav")]);
await p.waitForTimeout(2500);

// Mix: stemketen via het insertmenu.
await p.locator(".lane.trk[data-track] .hd .nm").first().click();
await p.keyboard.press("Tab");
await p.waitForTimeout(600);
const strip = p.locator(".mixer:not(.inspector) .strip:not(.master)", { has: p.locator(".sec.ins .slot.add") }).first();
await strip.locator(".sec.ins .slot.add").click();
ok("insertmenu: VOICE", (await p.locator(".ctxmenu", { hasText: "VOICE" }).count()) === 1);
await p.screenshot({ path: ".qa-out/site/voice-menu.png" });
await p.locator(".ctxmenu button", { hasText: "Voice chain" }).click();
await p.waitForTimeout(500);
const fxNames = async () => (await strip.locator(".sec.ins .slot").allInnerTexts()).map((x) => x.trim()).filter((x) => x && x !== "+");
const slots = await fxNames();
ok("stemketen: gate, EQ, de-esser, compressor, limiter", JSON.stringify(slots) === JSON.stringify(["Gate", "EQ", "De-esser", "Compressor", "Limiter"]), JSON.stringify(slots));

// Ruisonderdrukking: leren uit het stilste stuk.
await strip.locator(".sec.ins .slot.add").click();
await p.locator(".ctxmenu button", { hasText: "Noise reduction" }).click();
await p.waitForTimeout(500);
if (!(await p.locator(".fxwin").count())) await strip.locator(".sec.ins .slot.fx", { hasText: "Noise reduction" }).click();
await p.waitForSelector(".fxwin .fxlearn");
ok("leerknop", (await p.locator(".fxwin .fxlearn .b").innerText()) === "Learn noise");
await p.locator(".fxwin .fxlearn .b").click();
await p.waitForSelector(".fxwin .fxlearn .ok", { timeout: 20000 }).catch(() => {});
ok("profiel geleerd", (await p.locator(".fxwin .fxlearn .ok").count()) === 1, await p.locator(".fxwin .fxlearn .b").innerText());
await p.locator(".fxwin").screenshot({ path: ".qa-out/site/voice-denoise.png" });
await p.locator(".fxwin .wt button").click();

// Herladen: alles blijft (ook het profiel).
await p.waitForTimeout(1500);
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(1500);
if (!(await strip.count())) await p.keyboard.press("Tab");
await p.waitForTimeout(500);
ok("na herladen: zes inserts", (await fxNames()).length === 6, JSON.stringify(await fxNames()));
await strip.locator(".sec.ins .slot.fx", { hasText: "Noise reduction" }).click();
await p.waitForSelector(".fxwin .fxlearn");
ok("na herladen: profiel staat er", (await p.locator(".fxwin .fxlearn .ok").count()) === 1);
await p.locator(".fxwin .wt button").click();

// Export: Voice-over kiest Podcast (-16), het bestand meet -16 LUFS.
await p.keyboard.press("Tab");
await p.waitForTimeout(400);
await p.keyboard.press("Meta+Alt+b").catch(() => {});
await p.waitForTimeout(400);
if (!(await p.locator(".exportwin").count())) await p.keyboard.press("Control+Alt+b");
await p.waitForSelector(".exportwin");
const checked = await p.locator(".exportwin .loudrow label:has(input:checked)").innerText();
ok("export: Podcast -16 staat klaar", /Podcast/.test(checked), checked);
await p.locator(".exportwin").screenshot({ path: ".qa-out/site/voice-export.png" });
const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), p.locator(".exportwin .go .b").click()]);
const file = join(dir, "out.wav");
await dl.saveAs(file);
await p.waitForTimeout(500);
const msg = await p.locator(".exportwin .msg").innerText();
ok("melding noemt LUFS", /-16\.0 LUFS/.test(msg), msg);
// Het bestand zelf meten (24 bit stereo).
const buf = readFileSync(file);
let at = 12, data = null, ch = 2, sr = 48000, bits = 24;
while (at < buf.length) {
  const id = buf.toString("ascii", at, at + 4), size = buf.readUInt32LE(at + 4);
  if (id === "fmt ") { ch = buf.readUInt16LE(at + 10); sr = buf.readUInt32LE(at + 12); bits = buf.readUInt16LE(at + 22); }
  if (id === "data") { data = buf.subarray(at + 8, at + 8 + size); break; }
  at += 8 + size;
}
const n = data.length / (ch * bits / 8);
const chans = Array.from({ length: ch }, () => new Float32Array(n));
for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
  const o = (i * ch + c) * 3;
  chans[c][i] = data.readIntLE(o, 3) / 8388608;
}
const m = measureLoudness(chans, sr);
ok("bestand: -16 LUFS (± 0,2)", Math.abs(m.integrated + 16) <= 0.2, m.integrated?.toFixed(2));
ok("bestand: true peak onder -1 dBTP (+0,1)", m.truePeak <= -0.9, m.truePeak?.toFixed(2));
await p.locator(".exportwin").evaluate((el) => el.closest(".win-overlay")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));

// De meter met een nagebootste motor: getallen en kleur naar het doel.
const p2 = await ctx.newPage();
await p2.addInitScript(() => {
  localStorage.setItem("ohmydaw-dev-engine", "new");
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_ensure": case "engine_start": return { sampleRate: 48000, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
        case "engine_loudness": window.__loudArgs = args; return [{ momentary: -18.24, short: -16.71, integrated: -16.3, truePeak: -0.4 }, ...args.tracks.map(() => ({ momentary: -30, short: -31, integrated: -29.5, truePeak: -9 }))];
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, tick: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: null, inputLatencyMs: null, dropouts: 0, laps: 0 };
        case "engine_missing_samples": case "engine_devices": return [];
        default: return null;
      }
    },
  };
});
await p2.goto(p.url(), { waitUntil: "networkidle" });
await p2.waitForTimeout(2000);
const vals = await p2.locator(".tools .tloud .lv > span").allInnerTexts();
ok("meter: getallen uit de motor", JSON.stringify(vals) === JSON.stringify(["-18.2", "-16.7", "-16.3", "-0.4"]), JSON.stringify(vals));
ok("meter: I binnen 1 LU van -16 is goed", (await p2.locator(".tloud .lv-integrated > span").getAttribute("data-state")) === "ok");
ok("meter: TP boven -1 is rood", (await p2.locator(".tloud .lv-truePeak > span").getAttribute("data-state")) === "over");
await p2.locator(".tools .tloud").screenshot({ path: ".qa-out/site/voice-meter.png" });
await b.close();
console.log(bad ? `${bad} fout(en)` : "Alles goed.");
process.exit(bad ? 1 : 0);
