// VCA in een VCA en meebewegende faders (docs/vca.md), headless met een nagebootste app: de fader van een lid toont zijn
// eigen stand plus die van de VCA, het wiel erop zet alleen zijn eigen stand, een VCA gaat in een nieuwe VCA (Mod+Alt+V op
// de VCA), de motor krijgt alle drie opgeteld, en het menu biedt geen VCA aan die een kring maakt.
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.setItem("ohmydaw-dev-engine", "new"));
if (!(await p.getByRole("button", { name: /create/i }).count())) await p.locator(".pj-btn.primary").click();
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.waitForTimeout(800);
await ctx.addInitScript(() => {
  const SR = 48000;
  const log = (window.__calls = []);
  let t0 = 0;
  let playing = false;
  const info = () => ({ sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake", lowLatency: false, lowLatencyRefused: false });
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      if (cmd !== "engine_status") log.push([cmd, args && !(args instanceof Uint8Array) ? JSON.stringify(args) : ""]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info();
        case "engine_missing_samples": return [];
        case "engine_play_range": playing = true; t0 = performance.now(); return null;
        case "engine_stop": playing = false; return null;
        case "engine_status_bin": throw new Error("command not found");
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing, frame: playing ? Math.round(((performance.now() - t0) / 1000) * SR) : 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 6, inputLatencyMs: 6, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);
const project = () => p.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data;
});
const mod = process.platform === "darwin" ? "Meta" : "Control";
const heads = () => p.locator(".lane.trk[data-track]:not(.masterlane):not(.special) > .hd");

// Twee sporen erbij (drie in totaal), de eerste twee kiezen en een VCA maken.
const fader = (id) => p.locator(`.lane.trk[data-track="${id}"] > .hd .mfader`).first();
const shownDb = async (id) => parseFloat((await fader(id).locator(".val").innerText()).replace("−", "-"));
const wheel = async (id, ticks) => {
  const bb = await fader(id).boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  for (let i = 0; i < Math.abs(ticks); i++) { await p.mouse.wheel(0, ticks < 0 ? 100 : -100); await p.waitForTimeout(30); }
  await p.waitForTimeout(1800);
};
await p.mouse.click(700, 400);
await p.keyboard.press(`${mod}+Shift+N`);
await p.waitForTimeout(400);
await heads().nth(0).locator(".nm").click();
await p.keyboard.press(`${mod}+Alt+V`);
await p.waitForTimeout(600);
await p.keyboard.press("Escape");
await p.waitForTimeout(800);
let d = await project();
const V = d.tracks.find((t) => t.kind === "vca");
const a = d.tracks.find((t) => t.vca === V.id);
ok("VCA met een lid", !!V && !!a);
await wheel(V.id, -8);
d = await project();
const vdb = d.tracks.find((t) => t.id === V.id).volumeDb;
const own0 = d.tracks.find((t) => t.id === a.id).volumeDb ?? 0;
ok("lid: eigen stand blijft 0", own0 === 0 && vdb < -2, JSON.stringify({ vdb, own0 }));
let shown = await shownDb(a.id);
ok("fader van het lid toont de VCA erbij", Math.abs(shown - vdb) < 0.15, JSON.stringify({ shown, vdb }));
await wheel(a.id, -4);
d = await project();
const own1 = d.tracks.find((t) => t.id === a.id).volumeDb;
const vdb1 = d.tracks.find((t) => t.id === V.id).volumeDb;
shown = await shownDb(a.id);
ok("wiel op het lid zet alleen zijn eigen stand", own1 < -0.5 && vdb1 === vdb && Math.abs(shown - (own1 + vdb)) < 0.15, JSON.stringify({ own1, vdb1, shown }));
// De VCA in een nieuwe VCA.
await heads().filter({ has: p.locator(".vcatag") }).first().locator(".nm").click();
await p.keyboard.press(`${mod}+Alt+V`);
await p.waitForTimeout(600);
await p.keyboard.press("Escape");
await p.waitForTimeout(800);
d = await project();
const W = d.tracks.find((t) => t.kind === "vca" && t.id !== V.id);
ok("VCA in een nieuwe VCA", !!W && d.tracks.find((t) => t.id === V.id).vca === W.id, JSON.stringify(d.tracks.map((t) => [t.name, t.vca ?? ""])));
await wheel(W.id, -5);
d = await project();
const wdb = d.tracks.find((t) => t.id === W.id).volumeDb;
shown = await shownDb(a.id);
const vshown = await shownDb(V.id);
ok("lid toont alle drie", Math.abs(shown - (own1 + vdb + wdb)) < 0.15, JSON.stringify({ shown, own1, vdb, wdb }));
ok("VCA toont zichzelf plus W", Math.abs(vshown - (vdb + wdb)) < 0.15, JSON.stringify({ vshown }));
await p.mouse.click(700, 120);
await p.keyboard.press("Space");
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(400);
const sp = await p.evaluate(() => JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_arrangement").pop()?.[1] ?? "null")?.spec);
const st = sp?.tracks?.find((t) => t.id === a.id);
ok("motor: lid op eigen plus V plus W", Math.abs(st?.volumeDb - (own1 + vdb + wdb)) < 1e-9, JSON.stringify(st?.volumeDb));
// Demp W: het lid is stil.
await p.locator(`.lane.trk[data-track="${W.id}"] > .hd button.b`, { hasText: /^M$/ }).click();
await p.waitForTimeout(400);
await p.keyboard.press("Space");
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(400);
const sp2 = await p.evaluate(() => JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_arrangement").pop()?.[1] ?? "null")?.spec);
ok("W gedempt: lid stil", sp2?.tracks?.find((t) => t.id === a.id)?.audible === false);
await p.locator(`.lane.trk[data-track="${W.id}"] > .hd button.b`, { hasText: /^M$/ }).click();
// Menu van W: V staat er niet in (W in V is een kring).
const wb = await p.locator(`.lane.trk[data-track="${W.id}"] > .hd`).boundingBox();
await p.mouse.click(wb.x + 8, wb.y + wb.height - 4, { button: "right" });
await p.waitForTimeout(300);
const items = await p.locator(".ctxmenu button").allInnerTexts();
const vname = d.tracks.find((t) => t.id === V.id).name;
ok("menu van W: geen kring", items.some((t) => /No VCA/.test(t)) && !items.some((t) => t.trim() === vname), JSON.stringify(items.filter((t) => /VCA/.test(t))));
await p.keyboard.press("Escape");
if (process.env.DEVLOG) {
  const r = await p.locator(".edit").boundingBox();
  await p.screenshot({ path: "public/devlog/vca-nest.jpg", quality: 85, clip: { x: r.x + r.width - 760, y: r.y, width: 760, height: 330 } });
}
ok("geen paginafouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} fout(en)` : "\nVCA in een VCA: alles goed");
process.exit(fails ? 1 : 0);
