// Meetlat voor de nieuwe vensters met 150 sporen (bugjacht 5-12-2026): EQ (oude EQ's, dus ook het omzetten bij openen),
// analyzer, sampler met zones, versies van het project en de command palette. Per venster: hoe lang openen duurt, en de
// tijd tussen beelden terwijl je met het venster open door de sporen scrolt. Nagebootste app met een projectmap.
// `node .qa-out/site/heavywindows.mjs [basis] [sporen] [regions per spoor]`
import { chromium } from "playwright";
import { bigData } from "./bigproject.mjs";
const BASE = process.argv[2] ?? "http://localhost:4027";
const N = Number(process.argv[3] ?? 150);
const REG = Number(process.argv[4] ?? 20);
const FILE = "/fake/Heavy/Heavy.ohmydaw";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 900 } });
const errs = [];
await ctx.addInitScript(() => {
  const fs = () => JSON.parse(localStorage.getItem("fake-fs") ?? "{}");
  const put = (path, text) => { const f = fs(); f[path] = text; localStorage.setItem("fake-fs", JSON.stringify(f)); };
  const vers = () => JSON.parse(localStorage.getItem("fake-versions") ?? "[]");
  const info = { sampleRate: 48000, bufferFrames: 256, outputLatencyMs: 5, inputLatencyMs: 5, inputChannels: 2, outputChannels: 2, device: "Fake", host: "Fake" };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args, opts) => {
      switch (cmd) {
        case "plugin:app|version": return "0.45.0";
        case "project_read": return fs()[args.file];
        case "project_write_raw": { (window.__writes ??= []).push(performance.now()); const h = opts?.headers ?? {}; put(decodeURIComponent(h["x-file"] ?? h.get?.("x-file") ?? ""), new TextDecoder().decode(args)); return null; }
        case "project_versions": return vers().map(({ name, modified, bytes }) => ({ name, modified, bytes }));
        case "project_version_read": return vers().find((v) => v.name === args.name)?.json;
        case "project_lock_state": return { state: "free" };
        case "project_lock": case "project_unlock": case "project_backup_now": return null;
        case "project_missing": return [];
        case "engine_ensure": case "engine_start": return info;
        case "engine_missing_samples": return [];
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, tick: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: null, inputLatencyMs: null, dropouts: 0, laps: 0 };
        case "engine_devices": case "engine_midi_ports": case "engine_midi_outputs": case "samples_roots": case "plugins_list": case "recordings_list": return [];
        default: return null;
      }
    },
  };
});
await ctx.addInitScript(() => {
  window.__long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true }); } catch {}
});
const p = await ctx.newPage();
p.on("pageerror", (e) => errs.push(`${e.message} @ ${(e.stack ?? "").split("\n")[1]?.trim()}`));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
const data = { ...bigData(N, REG), key: { tonic: "C", mode: "major" }, bpm: 120 };
// Spoor 2: een sampler met vier zones (de takes ontbreken hier; het venster tekent zonder golfvorm).
data.tracks[1].instrument = { type: "sampler", take: "t0", root: 48, hi: 54, zones: [{ take: "t1", root: 60, lo: 55, hi: 62, vlo: 0, vhi: 64 }, { take: "t2", root: 60, lo: 55, hi: 62, vlo: 65, vhi: 127 }, { take: "t3", root: 64, lo: 63, hi: 127, vlo: 0, vhi: 127 }] };
const file = (d) => JSON.stringify({ format: 1, id: "11111111-2222-4333-8444-666666666666", title: "Heavy", challengeId: "free", data: d, takes: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
const older = (k) => ({ name: `Heavy ${k}.ohmydaw`, modified: Date.now() - k * 3600e3, bytes: 300000, json: file({ ...bigData(N, 2), bpm: 100 + k }) });
await p.evaluate(({ FILE, cur, vs }) => {
  localStorage.setItem("fake-fs", JSON.stringify({ [FILE]: cur }));
  localStorage.setItem("fake-versions", JSON.stringify(vs));
}, { FILE, cur: file(data), vs: [1, 2, 3].map(older) });
const t0 = Date.now();
await p.goto(`${BASE}/studio/file?path=${encodeURIComponent(FILE)}`, { waitUntil: "networkidle" });
await p.waitForSelector(".lane.trk[data-track]:not(.special)", { timeout: 60000 });
console.log(`openen: ${Date.now() - t0} ms, ${await p.locator(".lane.trk[data-track]:not(.special)").count()} sporen in beeld`);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(3000);
const mod = process.platform === "darwin" ? "Meta" : "Control";

const frames = async (act) => {
  await p.evaluate(() => {
    window.__ft = [];
    let last = performance.now();
    const f = (t) => { window.__ft.push(t - last); last = t; if (window.__ftOn) requestAnimationFrame(f); };
    window.__ftOn = true;
    requestAnimationFrame(f);
  });
  await act();
  const ft = await p.evaluate(() => { window.__ftOn = false; return window.__ft.slice(2); });
  ft.sort((a, c) => a - c);
  const q = (x) => ft[Math.min(ft.length - 1, Math.floor(ft.length * x))]?.toFixed(1);
  return `${ft.length} beelden, mediaan ${q(0.5)} ms, 95% ${q(0.95)} ms, zwaarste ${q(1)} ms, ${ft.filter((x) => x > 20).length} boven 20 ms`;
};
const scroll = async () => {
  const tl = await p.locator(".lane.trk[data-track]:not(.special) > .tl").first().boundingBox();
  await p.mouse.move(tl.x - 150, 600);
  for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, 120); await p.waitForTimeout(16); }
  for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(16); }
};
const results = [];
const run = async (name, open, sel, close) => {
  const s = Date.now();
  let opened = -1;
  const ft = await frames(async () => {
    await open();
    await p.waitForSelector(sel, { timeout: 20000 });
    opened = Date.now() - s;
    await p.waitForTimeout(600);
  });
  const sc = await frames(scroll);
  results.push(`${name}: open in ${opened} ms (${ft}); scrollen met het venster open: ${sc}`);
  await close();
  await p.waitForTimeout(500);
};
if (process.env.SHOT) {
  await p.keyboard.press(`${process.platform === "darwin" ? "Meta" : "Control"}+Equal`);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: process.env.SHOT, type: "jpeg", quality: 82 });
  console.log("beeld:", process.env.SHOT);
  await b.close();
  process.exit(0);
}
// PROFOPEN=eq|sampler: een profiel van alleen het openen van dat venster (klik tot het venster er staat plus 300 ms).
async function profiled(fn) {
  if (!process.env.PROFOPEN) return fn();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  await fn();
  await p.waitForTimeout(300);
  const { profile } = await cdp.send("Profiler.stop");
  summarize(profile);
}
function summarize(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const incl = new Map();
  profile.samples.forEach((id, i) => {
    const dt = (profile.timeDeltas[i] ?? 0) / 1000;
    const n = byId.get(id);
    const k = `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber}`;
    self.set(k, (self.get(k) ?? 0) + dt);
    const seen = new Set();
    for (let x = id; x !== undefined; x = parent.get(x)) {
      const m = byId.get(x);
      const kk = `${m.callFrame.functionName || "(anon)"} ${m.callFrame.url.split("/").pop()}:${m.callFrame.lineNumber}`;
      if (seen.has(kk)) continue;
      seen.add(kk);
      incl.set(kk, (incl.get(kk) ?? 0) + dt);
    }
  });
  console.log("ZELF\n" + [...self].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms ${k}`).join("\n"));
  console.log("INCL\n" + [...incl].sort((a, b) => b[1] - a[1]).filter(([k]) => !/react-dom|scheduler|\(root\)|\(program\)|\(idle\)/.test(k)).slice(0, 40).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms ${k}`).join("\n"));
}
if (process.env.PROF) {
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
  await cdp.send("Profiler.start");
  await p.waitForTimeout(7000);
  const { profile } = await cdp.send("Profiler.stop");
  summarize(profile);
  await b.close();
  process.exit(0);
}
results.push(`zonder venster, scrollen: ${await frames(scroll)}`);
await run("command palette", () => p.keyboard.press(`${mod}+Shift+P`), ".cpal", () => p.keyboard.press("Escape"));
await run("analyzer", () => p.keyboard.press(`${mod}+Alt+y`), ".anwin", () => p.keyboard.press(`${mod}+Alt+y`));
// Wat de andere sessies op 5-12-2026 uitbrachten: stemapparaat, Remote, thema's, radial menu, Browser, gedeelde workspaces.
await run("stemapparaat", () => p.locator(".tools .tnblock").click(), ".tunwin", () => p.keyboard.press("Escape"));
await run("Remote-paneel", () => p.locator(".tools .rmbtn").click(), ".rmpop", () => p.keyboard.press("Escape"));
await run("themavenster", () => p.evaluate(() => window.dispatchEvent(new Event("studio:theme"))), ".czwin[data-section=theme]", () => p.keyboard.press("Escape"));
{
  const s = Date.now();
  await p.evaluate(() => window.dispatchEvent(new Event("studio:theme")));
  await p.waitForSelector(".czwin[data-section=theme]");
  const ft = await frames(async () => {
    for (const name of ["OhMyDAW Light", "Session Grey", "OhMyDAW Dark"]) { await p.locator(".thm-row", { hasText: name }).first().click(); await p.waitForTimeout(400); }
  });
  results.push(`thema drie keer wisselen: ${Date.now() - s} ms (${ft})`);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
}
await run("radial menu", () => p.evaluate(() => window.dispatchEvent(new Event("ohmydaw:radial"))), ".radial", () => p.keyboard.press("Escape"));
await run("browser", () => p.keyboard.press(`${mod}+b`), ".brw", () => p.keyboard.press(`${mod}+b`));
await run("gedeelde workspaces", () => p.evaluate(() => window.dispatchEvent(new CustomEvent("studio:shared-ws", { detail: "browse" }))), ".sws", () => p.keyboard.press("Escape"));
// EQ en sampler via de Mix.
await p.keyboard.press(`${mod}+=`);
await p.waitForSelector(".mixer:not(.inspector) .strip", { timeout: 20000 });
await p.waitForTimeout(1500);
const mixFt = await frames(async () => {
  const m = await p.locator(".mixer:not(.inspector)").first().boundingBox();
  await p.mouse.move(m.x + m.width / 2, m.y + 100);
  for (let i = 0; i < 30; i++) { await p.mouse.wheel(120, 0); await p.waitForTimeout(16); }
});
results.push(`Mix met ${N} stroken, zijwaarts scrollen: ${mixFt}`);
const strip = (i) => p.locator(".mixer:not(.inspector) .strip").nth(i + 1);
{
  const s = Date.now();
  const ft = await frames(async () => {
    const go = async () => { await strip(0).locator(".slot.fx.on:not(.instslot)").first().click(); await p.waitForSelector(".fxwin.eqwin", { timeout: 20000 }); };
    await (process.env.PROFOPEN === "eq" ? profiled(go) : go());
    results.push(`EQ open in ${Date.now() - s} ms`);
    await p.waitForTimeout(1500);
  });
  results.push(`EQ open, 1,5 s stil: ${ft}`);
  const drag = await frames(async () => {
    const g = await p.locator(".eqgraph").first().boundingBox();
    await p.mouse.move(g.x + g.width * 0.5, g.y + g.height * 0.5);
    await p.mouse.down();
    for (let i = 0; i < 40; i++) { await p.mouse.move(g.x + g.width * (0.3 + i * 0.01), g.y + g.height * (0.3 + (i % 10) * 0.03)); await p.waitForTimeout(16); }
    await p.mouse.up();
  });
  results.push(`EQ: in de grafiek slepen: ${drag}`);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
}
{
  const s = Date.now();
  const ft = await frames(async () => {
    const go = async () => { await strip(1).locator(".instslot").first().click(); await p.waitForSelector(".smpwin", { timeout: 20000 }); };
    await (process.env.PROFOPEN === "sampler" ? profiled(go) : go());
    results.push(`sampler open in ${Date.now() - s} ms, ${await p.locator(".smpwin .smpzones button[data-zone]").count()} zones`);
    await p.waitForTimeout(800);
  });
  results.push(`sampler: ${ft}`);
  const clicks = await frames(async () => {
    for (let k = 0; k < 4; k++) { await p.locator(`.smpwin .smpzones button[data-zone='${k}']`).click(); await p.waitForTimeout(80); }
    await p.locator(".smpwin button[data-act=rr]").click().catch(() => {});
    await p.waitForTimeout(300);
  });
  results.push(`sampler: zones kiezen en RR: ${clicks}`);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
}
await p.keyboard.press(`${mod}+=`);
await p.waitForTimeout(1200);
await run("versies", async () => {
  await p.locator(".appbar .ttl").click();
  await p.waitForSelector(".ctxmenu");
  await p.locator(".ctxmenu button", { hasText: "Versions…" }).click();
}, ".edwin.ver .uh-row", () => p.keyboard.press("Escape"));
{
  const s = Date.now();
  await p.locator(".appbar .ttl").click();
  await p.locator(".ctxmenu button", { hasText: "Versions…" }).click();
  await p.locator(".edwin.ver [data-version='Heavy 2.ohmydaw']").click();
  await p.waitForSelector(".edwin.ver .ver-sum");
  results.push(`versie kiezen tot samenvatting: ${Date.now() - s} ms (${await p.locator(".edwin.ver .ver-sum").innerText()})`);
  await p.keyboard.press("Escape");
}
console.log(results.join("\n"));
if (process.env.WHY) console.log("lang:", JSON.stringify(await p.evaluate(() => window.__long.filter(([, d]) => d > 300))), "schrijven:", JSON.stringify(await p.evaluate(() => (window.__writes ?? []).map(Math.round))));
console.log(errs.length ? `FOUTEN: ${errs.join(" | ")}` : "geen paginafouten");
await b.close();
