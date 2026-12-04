// Regions stap 9d (docs/regions-ux.md): scrubben. Met een nagebootste motor: slepen met Cmd+Shift in een baan zet eerst
// een stuk mix klaar (engine_scrub_prepare) en stuurt daarna de leeskop (engine_scrub, vooruit en achteruit); loslaten
// zet hem uit. OLD=1: een app zonder leeskop, dan korte stukjes vanaf de muis (engine_play_range met een eind).
// Alt+Shift blijft razor.
// node .qa-out/site/scrub.mjs [basis-url]
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const OLD = !!process.env.OLD;
await ctx.addInitScript((old) => {
  const SR = 48000;
  window.__calls = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  let playing = false;
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
      if (cmd.startsWith("engine_play") || cmd.startsWith("engine_scrub") || cmd === "engine_stop" || cmd === "engine_set_click") window.__calls.push([cmd, args]);
      if (old && cmd.startsWith("engine_scrub")) throw new Error("command engine_scrub_prepare not found");
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info;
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
}, OLD);
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.removeItem("ohmydaw-mouse"));
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);
const mod = process.platform === "darwin" ? "Meta" : "Control";
const tl = await p.locator(".lane.trk[data-track]:not(.special) > .tl").first().boundingBox();
await p.evaluate(() => (window.__calls.length = 0));
for (const k of [mod, "Shift"]) await p.keyboard.down(k);
await p.mouse.move(tl.x + 100, tl.y + tl.height / 2);
await p.mouse.down();
for (let i = 1; i <= 12; i++) {
  await p.mouse.move(tl.x + 100 + i * 15, tl.y + tl.height / 2);
  await p.waitForTimeout(50);
}
await p.mouse.up();
for (const k of ["Shift", mod]) await p.keyboard.up(k);
await p.waitForTimeout(400);
const calls = await p.evaluate(() => window.__calls);
if (OLD) {
  const ranges = calls.filter(([c]) => c === "engine_play_range").map(([, a]) => [a.start, a.end]);
  ok("oude app: stukjes gespeeld", ranges.length >= 4, String(ranges.length));
  ok("oude app: elk stukje 40 tot 120 ms", ranges.length > 0 && ranges.every(([s, e]) => e !== null && e - s >= 0.04 * 48000 - 1 && e - s <= 0.12 * 48000 + 1), JSON.stringify(ranges.slice(0, 3)));
  ok("oude app: loslaten stopt", calls.at(-1)?.[0] === "engine_stop", JSON.stringify(calls.at(-1)));
} else {
  const prep = calls.filter(([c]) => c === "engine_scrub_prepare");
  const heads = calls.filter(([c]) => c === "engine_scrub").map(([, a]) => a);
  ok("stuk mix klaargezet", prep.length >= 1 && prep[0][1].frames > 0, JSON.stringify(prep[0]?.[1] && { from: prep[0][1].from, frames: prep[0][1].frames }));
  ok("leeskop volgt de muis", heads.filter((a) => a.active).length >= 4, String(heads.length));
  const fr = heads.filter((a) => a.active).map((a) => a.frame);
  ok("vooruit: doel loopt op", fr.at(-1) > fr[0], `${fr[0]} -> ${fr.at(-1)}`);
  ok("geen stukjes meer", !calls.some(([c]) => c === "engine_play_range"));
  ok("klik uit bij scrubben", calls.some(([c, a]) => c === "engine_set_click" && a && Object.values(a).includes(false)));
  ok("loslaten zet de leeskop uit", calls.at(-1)?.[0] === "engine_scrub" && calls.at(-1)[1].active === false, JSON.stringify(calls.at(-1)));
  // Terug slepen: het doel daalt (achteruit horen).
  await p.evaluate(() => (window.__calls.length = 0));
  for (const k of [mod, "Shift"]) await p.keyboard.down(k);
  await p.mouse.move(tl.x + 300, tl.y + tl.height / 2);
  await p.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await p.mouse.move(tl.x + 300 - i * 20, tl.y + tl.height / 2);
    await p.waitForTimeout(50);
  }
  await p.mouse.up();
  for (const k of ["Shift", mod]) await p.keyboard.up(k);
  await p.waitForTimeout(300);
  const back = (await p.evaluate(() => window.__calls)).filter(([c, a]) => c === "engine_scrub" && a.active).map(([, a]) => a.frame);
  ok("achteruit: doel daalt", back.length >= 3 && back.at(-1) < back[0], `${back[0]} -> ${back.at(-1)}`);
}
// Alt+Shift (zonder Cmd) is nog steeds razor, geen scrub.
await p.evaluate(() => (window.__calls.length = 0));
for (const k of ["Alt", "Shift"]) await p.keyboard.down(k);
await p.mouse.move(tl.x + 100, tl.y + tl.height / 2);
await p.mouse.down();
await p.mouse.move(tl.x + 260, tl.y + tl.height / 2, { steps: 6 });
await p.mouse.up();
for (const k of ["Shift", "Alt"]) await p.keyboard.up(k);
await p.waitForTimeout(300);
ok("Alt+Shift: razor, niet scrubben", (await p.locator(".razor").count()) === 1 && !(await p.evaluate(() => window.__calls.some(([c]) => c === "engine_play_range"))));
if (process.env.DEVLOG) {
  await p.keyboard.press("Escape");
  await p.keyboard.press(`${mod}+Slash`);
  await p.waitForTimeout(800);
  const sec = p.locator(".mousemods");
  await sec.scrollIntoViewIfNeeded();
  await sec.screenshot({ path: "public/devlog/scrub.jpg", quality: 85 });
}
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
