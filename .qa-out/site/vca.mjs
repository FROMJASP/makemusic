// VCA-faders (docs/vca.md), headless met een nagebootste app: twee sporen kiezen en Mod+Alt+V maakt een VCA, zijn fader
// telt op bij het volume van de leden in de motor (niet bij het derde spoor), zijn lijn telt op bij hun lijn, dempen dempt
// ze, en de VCA staat in de mixer zonder pan, meter of inserts. DEVLOG=1 maakt public/devlog/vca.jpg.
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
await p.mouse.click(700, 400);
await p.keyboard.press(`${mod}+Shift+N`);
await p.waitForTimeout(400);
await p.keyboard.press(`${mod}+Shift+N`);
await p.waitForTimeout(600);
await heads().nth(0).locator(".nm").click();
await heads().nth(1).locator(".nm").click({ modifiers: ["Shift"] });
await p.keyboard.press(`${mod}+Alt+V`);
await p.waitForTimeout(600);
await p.keyboard.press("Escape");
await p.waitForTimeout(1000);
let d = await project();
const vca = d.tracks.find((t) => t.kind === "vca");
const memberIds = d.tracks.filter((t) => t.vca === vca?.id).map((t) => t.id);
const other = d.tracks.find((t) => !t.kind && !t.vca);
ok("VCA gemaakt met twee leden", !!vca && memberIds.length === 2 && !!other, JSON.stringify({ vca: vca?.name, n: memberIds.length }));
const vhead = p.locator(`.lane.trk[data-track="${vca.id}"] > .hd`);
const hc = await Promise.all([".vcatag", ".mfader", ".th-pan", "button.rec, .b.rec"].map((q) => vhead.locator(q).count()));
ok("VCA-kop: label en fader, geen pan of opnemen", hc[0] === 1 && hc[1] >= 1 && hc[2] === 0 && hc[3] === 0, JSON.stringify(hc));

// De VCA op -6 dB en een lid op -3 dB (in het project, zoals de fader het zet); de motor krijgt -6 en -9, het derde 0.
await p.evaluate(() => 0);
const setDb = async (id, db) => {
  const f = p.locator(`.lane.trk[data-track="${id}"] > .hd .mfader`).first();
  const bb = await f.boundingBox();
  await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(200);
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  // Het wiel: elke stap 1 dB omlaag (Shift fijner), zie MeterFader.
  for (let i = 0; i < Math.abs(db); i++) { await p.mouse.wheel(0, db < 0 ? 100 : -100); await p.waitForTimeout(30); }
  await p.waitForTimeout(400);
};
await setDb(vca.id, -6);
await setDb(memberIds[0], -3);
await p.waitForTimeout(800);
d = await project();
const vdb = d.tracks.find((t) => t.id === vca.id).volumeDb ?? 0;
const m0 = d.tracks.find((t) => t.id === memberIds[0]).volumeDb ?? 0;
ok("faders gezet", vdb < -1 && m0 < -1, JSON.stringify({ vdb, m0 }));
await p.mouse.click(700, 120);
await p.keyboard.press("Space");
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(400);
const spec = () => p.evaluate(() => JSON.parse(window.__calls.filter((c) => c[0] === "engine_set_arrangement").pop()?.[1] ?? "null")?.spec);
let sp = await spec();
const st = (id) => sp?.tracks?.find((t) => t.id === id);
ok("motor: lid krijgt zijn fader plus de VCA", Math.abs(st(memberIds[0])?.volumeDb - (m0 + vdb)) < 1e-9 && Math.abs(st(memberIds[1])?.volumeDb - vdb) < 1e-9, JSON.stringify(sp?.tracks?.map((t) => [t.id.slice(0, 4), t.volumeDb])));
ok("motor: het derde spoor niet, de VCA stil en geen bus", (st(other.id)?.volumeDb ?? 0) === (other.volumeDb ?? 0) && st(vca.id)?.regions.length === 0 && !st(vca.id)?.isBus && memberIds.every((id) => !st(id)?.bus));

// De VCA dempen: de leden stil in de motor.
await vhead.locator("button.b", { hasText: /^M$/ }).click();
await p.waitForTimeout(500);
await p.keyboard.press("Space");
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(400);
sp = await spec();
ok("VCA gedempt: leden stil, derde spoor niet", memberIds.every((id) => st(id)?.audible === false) && st(other.id)?.audible === true);
await vhead.locator("button.b", { hasText: /^M$/ }).click();
await p.waitForTimeout(300);

// Een lijn op de VCA: het lid zonder eigen lijn krijgt die lijn plus zijn fader.
const vhb = await vhead.boundingBox();
await p.mouse.click(vhb.x + 8, vhb.y + vhb.height - 4, { button: "right" });
await p.locator(".ctxmenu button", { hasText: "Show automation" }).click();
await p.waitForTimeout(300);
const lane = p.locator(`.lane.trk.autolane`).first();
const box = await lane.locator(".autobox svg").first().boundingBox();
await p.mouse.click(box.x + 72 * 2 + 10, box.y + box.height * 0.3);
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(800);
await p.keyboard.press("Space");
await p.waitForTimeout(400);
d = await project();
const vlane = d.tracks.find((t) => t.id === vca.id).automation?.volume ?? [];
sp = await spec();
const mauto = st(memberIds[0])?.volumeAuto ?? [];
ok("VCA-lijn: lid krijgt de lijn plus zijn fader", vlane.length === 1 && mauto.length === 1 && Math.abs(mauto[0][1] - (vlane[0].v + m0)) < 1e-9, JSON.stringify({ vlane, mauto }));
ok("derde spoor zonder lijn", !(st(other.id)?.volumeAuto?.length));
if (process.env.DEVLOG) {
  const r = await p.locator(".edit").boundingBox();
  await p.screenshot({ path: "public/devlog/vca.jpg", quality: 85, clip: { x: r.x + r.width - 760, y: r.y, width: 760, height: 380 } });
}

// De mixer: de VCA als strook met fader, zonder pan of inserts.
await p.locator(".views.seg .b", { hasText: "Mix" }).click();
await p.waitForTimeout(600);
const strip = p.locator(".mixer:not(.inspector) .strip:not(.master)").filter({ has: p.locator(".plate", { hasText: vca.name }) }).first();
ok("VCA-strook in de mixer", (await strip.count()) === 1);
const sc = await Promise.all([".sec.pn .knob", ".slot.fx.add", ".slot.send.add, .slot.snd.add"].map((q) => strip.locator(q).count()));
ok("VCA-strook: geen pan, geen insert om te kiezen", sc[0] === 0 && sc[1] === 0, JSON.stringify(sc));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} mislukt` : "\nAlles goed");
process.exit(fails ? 1 : 0);
