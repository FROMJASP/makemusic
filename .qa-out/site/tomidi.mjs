// Audio naar MIDI (docs/sampler.md, stap 3): regionmenu "To MIDI" maakt een nieuw spoor met één MIDI-blok. Melody met een
// nagebootste toonhoogtemeting (C4 en G4), Drums met nagebootste aanslagen (de klank komt echt uit de take), Chords echt
// uit het geluid (een C-akkoord in de take). Eén undo-stap per keer.
// node .qa-out/site/tomidi.mjs [basis-url]   DEVLOG=1 maakt public/devlog/tomidi.jpg
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
// 4 s op 48 kHz: een C-majeurakkoord (C4 E4 G4).
const SR0 = 48000, n = SR0 * 4, w = Buffer.alloc(44 + n * 2);
w.write("RIFF", 0); w.writeUInt32LE(36 + n * 2, 4); w.write("WAVE", 8); w.write("fmt ", 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
w.writeUInt32LE(SR0, 24); w.writeUInt32LE(SR0 * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write("data", 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) {
  const t = i / SR0;
  const v = [261.63, 329.63, 392.0].reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) / 3;
  w.writeInt16LE(Math.round(v * 12000), 44 + i * 2);
}
const f = join(mkdtempSync(join(tmpdir(), "tomidi-")), "Keys.wav");
writeFileSync(f, w);
await ctx.addInitScript(() => {
  const SR = 48000;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  let playing = false;
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd) => {
      const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info;
        // Toonhoogte: stap 10 ms, 1 s C4, 1 s G4.
        case "engine_take_pitch": return Float32Array.from([0.01, ...Array(100).fill(261.63), ...Array(100).fill(392.0)]).buffer;
        // Aanslagen: op elke halve seconde, sterkte 1.
        case "engine_take_transients": {
          const v = new DataView(new ArrayBuffer(12 * 4));
          [0.0, 0.5, 1.0, 1.5].forEach((t, i) => { v.setFloat64(i * 12, t, true); v.setFloat32(i * 12 + 8, 1, true); });
          return v.buffer;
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
const convert = async (what) => {
  const box = await rg.boundingBox();
  await p.mouse.click(box.x + 30, box.y + box.height - 8, { button: "right" });
  await p.waitForTimeout(400);
  if (what === "Melody" && process.env.DEVLOG) await p.screenshot({ path: "public/devlog/tomidi.jpg", quality: 82, clip: { x: 0, y: 0, width: 1100, height: 620 } });
  await p.locator(".ctxmenu .choice", { hasText: "To MIDI" }).locator("button", { hasText: new RegExp(`^${what}$`) }).click();
  await p.waitForTimeout(3500);
  const d = await saved();
  const t = d.tracks.find((x) => x.name.endsWith(` ${what}`));
  return { d, t, notes: t ? d.midiClips?.[t.id]?.[0]?.notes ?? [] : [] };
};
let r = await convert("Melody");
ok("melody: nieuw spoor onder het origineel", !!r.t && r.d.tracks.indexOf(r.t) === 1, r.d.tracks.map((x) => x.name).join(", "));
ok("melody: C4 en G4", JSON.stringify(r.notes.map((x) => x.pitch)) === "[60,67]", JSON.stringify(r.notes.map((x) => [x.pitch, x.start, x.length])));
r = await convert("Drums");
ok("drums: vier slagen met de kit", r.notes.length === 4 && r.notes.every((x) => [36, 38, 42].includes(x.pitch)) && r.t?.instrument?.type === "drums", JSON.stringify(r.notes.map((x) => [x.pitch, x.start])));
r = await convert("Chords");
const bass = r.notes.filter((x) => x.pitch < 48).map((x) => x.pitch);
ok("chords: C in de bas", bass.length > 0 && bass.every((x) => x === 36), JSON.stringify(r.notes.slice(0, 6).map((x) => [x.pitch, x.start, x.length])));
// Undo haalt het laatste spoor weg.
const before = (await saved()).tracks.length;
await p.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
ok("één undo-stap", (await saved()).tracks.length === before - 1);
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
