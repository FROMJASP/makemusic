// Video-export (docs/videoexport.md), met een nagebootste app: een projectmap met een video van 4 s die op 1 s begint
// (120 bpm: maat 0,5 tot 2,5). Rechtsklik op het videospoor > Export video with mix…: de mix gaat als wav (48 kHz,
// stereo, 24 bit, precies 4 s) naar project_video_export met de video en een naam; de melding noemt het bestand. Met
// een video die 0,5 s voor 0 begint komt er 0,5 s stilte voor. Het muxen zelf is getest in project/src/mux.rs (ffmpeg en
// AVFoundation). node .qa-out/site/videoexport.mjs   DEVLOG=1 maakt public/devlog/video-export.jpg
import { chromium } from "playwright";
import { bigData } from "./bigproject.mjs";
const BASE = process.env.BASE || "http://localhost:4027";
const FILE = "/fake/Song/Song.ohmydaw";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
let fails = 0;
const ok = (c, m, x = "") => { if (!c) fails++; console.log(c ? "OK  " : "FOUT", m, x); };
const errs = [];

await ctx.addInitScript(() => {
  const fs = () => JSON.parse(localStorage.getItem("fake-fs") ?? "{}");
  const put = (path, text) => { const f = fs(); f[path] = text; localStorage.setItem("fake-fs", JSON.stringify(f)); };
  const note = (x) => { const l = JSON.parse(sessionStorage.getItem("fake-log") ?? "[]"); l.push(x); sessionStorage.setItem("fake-log", JSON.stringify(l)); };
  const info = { sampleRate: 48000, bufferFrames: 256, outputLatencyMs: 5, inputLatencyMs: 5, inputChannels: 2, outputChannels: 2, device: "Fake", host: "Fake" };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0,
    unregisterCallback: () => {},
    convertFileSrc: (x) => x,
    invoke: async (cmd, args, opts) => {
      switch (cmd) {
        case "plugin:app|version": return "0.45.0";
        case "project_read": return fs()[args.file];
        case "project_write_raw": {
          const h = opts?.headers ?? {};
          put(decodeURIComponent(h["x-file"] ?? h.get?.("x-file") ?? ""), new TextDecoder().decode(args));
          return null;
        }
        case "project_video_export": {
          const h = opts?.headers ?? {};
          const g = (k) => decodeURIComponent(h[k] ?? h.get?.(k) ?? "");
          const v = new DataView(args.buffer, args.byteOffset, args.byteLength);
          note({ cmd, dir: g("x-dir"), video: g("x-video"), name: g("x-name"), bytes: args.length, ch: v.getUint16(22, true), rate: v.getUint32(24, true), bits: v.getUint16(34, true), data: v.getUint32(40, true) });
          return `Bounces/${g("x-name")}.mov`;
        }
        case "project_lock_state": return { state: "free" };
        case "project_lock": case "project_unlock": return null;
        case "project_missing": return [];
        case "engine_ensure": case "engine_start": return info;
        case "engine_missing_samples": return [];
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, tick: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: null, inputLatencyMs: null, dropouts: 0, laps: 0 };
        case "engine_devices": return [];
        default: return null;
      }
    },
  };
});

const p = await ctx.newPage();
p.on("pageerror", (e) => errs.push(e.message));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
const file = (data) => JSON.stringify({ format: 1, id: "11111111-2222-4333-8444-555555555555", title: "Song", challengeId: "free", data, takes: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
const vid = (start) => ({ id: "v1", name: "Scene 1.mp4", mime: "video/mp4", file: "Video/Scene 1.mp4", duration: 4, fps: 25, width: 640, height: 360, start });
const now = { ...bigData(1, 0), key: { tonic: "C", mode: "major" }, bpm: 120, video: vid(1) };
await p.evaluate(({ FILE, cur }) => {
  localStorage.setItem("fake-fs", JSON.stringify({ [FILE]: cur }));
  sessionStorage.removeItem("fake-log");
}, { FILE, cur: file(now) });
const log = () => p.evaluate(() => JSON.parse(sessionStorage.getItem("fake-log") ?? "[]"));

const openIt = async () => {
  await p.goto(`${BASE}/studio/file?path=${encodeURIComponent(FILE)}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(4000);
  if (!(await p.locator(".lane.trk[data-track]").count())) { await p.getByText("Show details").click().catch(() => {}); console.log((await p.locator("body").innerText()).slice(0, 1500)); console.log(errs.join("\n")); }
  await p.waitForSelector(".lane.trk[data-track]", { timeout: 20000 });
  await p.waitForTimeout(1000);
};
const exportIt = async () => {
  await p.addStyleTag({ content: ".vidwin{display:none!important}" });
  await p.locator(".special-video .hd").first().click({ button: "right" });
  await p.waitForSelector(".ctxmenu");
  if (process.env.DEVLOG && !globalThis.__shot) {
    globalThis.__shot = 1;
    const box = await p.locator(".ctxmenu").boundingBox();
    await p.screenshot({ path: "public/devlog/video-export.jpg", type: "jpeg", quality: 85, clip: { x: Math.max(0, box.x - 260), y: Math.max(0, box.y - 90), width: Math.min(900, box.width + 520), height: box.height + 140 } });
  }
  await p.locator(".ctxmenu button", { hasText: "Export video with mix…" }).click();
  for (let i = 0; i < 60 && !(await log()).some((x) => x.cmd === "project_video_export" && !x.seen); i++) await p.waitForTimeout(500);
  const l = await log();
  const hit = l.filter((x) => x.cmd === "project_video_export").at(-1);
  await p.evaluate(() => { const l = JSON.parse(sessionStorage.getItem("fake-log") ?? "[]"); l.forEach((x) => (x.seen = 1)); sessionStorage.setItem("fake-log", JSON.stringify(l)); });
  return hit;
};

await openIt();
ok((await p.locator(".special-video").count()) > 0, "videospoor zichtbaar");
let x = await exportIt();
ok(!!x, "project_video_export aangeroepen", JSON.stringify(x));
ok(x?.dir === "/fake/Song" && x?.video === "Video/Scene 1.mp4" && x?.name === "Song - Scene 1", "map, video en naam", JSON.stringify([x?.dir, x?.video, x?.name]));
ok(x?.ch === 2 && x?.rate === 48000 && x?.bits === 24, "wav: stereo, 48 kHz, 24 bit", JSON.stringify([x?.ch, x?.rate, x?.bits]));
const frames = (x?.data ?? 0) / 6;
ok(Math.abs(frames - 4 * 48000) <= 2, "precies de lengte van de video (4 s)", String(frames));
await p.waitForTimeout(400);
const toast = await p.locator(".toasts").innerText().catch(() => "");
ok(/Video exported: Song - Scene 1\.mov/.test(toast), "melding", JSON.stringify(toast));

// Begint de video 0,5 s voor 0: dan 0,5 s stilte ervoor, samen weer 4 s.
await p.evaluate(({ FILE, cur }) => localStorage.setItem("fake-fs", JSON.stringify({ [FILE]: cur })), { FILE, cur: file({ ...now, video: vid(-0.5) }) });
await openIt();
x = await exportIt();
const f2 = (x?.data ?? 0) / 6;
ok(Math.abs(f2 - 4 * 48000) <= 2, "video voor 0: weer 4 s", String(f2));

console.log(errs.length ? "paginafouten:\n" + errs.join("\n") : "geen paginafouten");
if (errs.length) fails++;
await b.close();
console.log(fails ? `${fails} FOUT` : "Video-export: alles klopt.");
process.exit(fails ? 1 : 0);
