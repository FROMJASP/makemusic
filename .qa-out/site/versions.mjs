// Versies van het project (docs/versions.md), met een nagebootste app: het projectbestand en twee eerdere versies staan
// in localStorage van de test ("schijf"). Titelmenu > Versions…, de lijst (nieuwste eerst, Today/Yesterday), de
// samenvatting, Restore (eerst een versie van nu, dan de oude in één undo-stap, het venster blijft), undo.
// node .qa-out/site/versions.mjs   DEVLOG=1 maakt public/devlog/versions.jpg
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
  const vers = () => JSON.parse(localStorage.getItem("fake-versions") ?? "[]");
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
        case "project_versions": note({ cmd, file: args.file }); return vers().map(({ name, modified, bytes }) => ({ name, modified, bytes }));
        case "project_version_read": return vers().find((v) => v.name === args.name)?.json;
        case "project_backup_now": {
          note({ cmd, file: args.file, bpm: JSON.parse(fs()[args.file]).data.bpm });
          return null;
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
const now = { ...bigData(1, 0), key: { tonic: "C", mode: "major" }, bpm: 120 };
const v1 = { ...bigData(3, 0), key: { tonic: "C", mode: "major" }, bpm: 90 };
const v2 = { ...bigData(2, 0), key: { tonic: "C", mode: "major" }, bpm: 100 };
const today = new Date(); today.setHours(9, 5, 0, 0);
const yesterday = new Date(today.getTime() - 86400000); yesterday.setHours(17, 40, 0, 0);
await p.evaluate(({ FILE, cur, vs }) => {
  localStorage.setItem("fake-fs", JSON.stringify({ [FILE]: cur }));
  localStorage.setItem("fake-versions", JSON.stringify(vs));
  sessionStorage.removeItem("fake-log");
}, { FILE, cur: file(now), vs: [{ name: "Song b.ohmydaw", modified: today.getTime(), bytes: 4096, json: file(v2) }, { name: "Song a.ohmydaw", modified: yesterday.getTime(), bytes: 3000, json: file(v1) }] });
const disk = () => p.evaluate((FILE) => JSON.parse(JSON.parse(localStorage.getItem("fake-fs"))[FILE]), FILE);
const log = () => p.evaluate(() => JSON.parse(sessionStorage.getItem("fake-log") ?? "[]"));
const tempo = async () => (await p.locator(".tempobox .v.click.tempo").textContent())?.trim();

await p.goto(`${BASE}/studio/file?path=${encodeURIComponent(FILE)}`, { waitUntil: "networkidle" });
await p.waitForTimeout(4000);
if (!(await p.locator(".lane.trk[data-track]").count())) { await p.screenshot({ path: ".qa-out/site/versions-fout.png" }); await p.getByText("Show details").click().catch(() => {}); console.log((await p.locator("body").innerText()).slice(0, 1500)); console.log(errs.join("\n")); }
await p.waitForSelector(".lane.trk[data-track]", { timeout: 20000 });
await p.waitForTimeout(1500);
ok((await tempo())?.startsWith("120"), "geopend op 120", await tempo());

await p.locator(".appbar .ttl").click();
await p.waitForSelector(".ctxmenu");
await p.locator(".ctxmenu button", { hasText: "Versions…" }).click();
await p.waitForSelector(".edwin.ver");
await p.waitForTimeout(400);
const rows = await p.locator(".edwin.ver .uh-row").allInnerTexts();
ok(rows.length === 3 && rows[0] === "Now" && /^Today 09:05/.test(rows[1]) && /^Yesterday 17:40/.test(rows[2]), "lijst: nu, vandaag, gisteren", JSON.stringify(rows));
ok(/4 KB/.test(rows[1]) && /3 KB/.test(rows[2]), "grootte erbij");
ok(await p.locator(".edwin.ver .rm-b .b").isDisabled(), "Restore pas na een keuze");
await p.locator('.edwin.ver [data-version="Song a.ohmydaw"]').click();
await p.waitForTimeout(300);
const sum = await p.locator(".edwin.ver .ver-sum").innerText();
ok(sum === "3 tracks · 0 regions", "samenvatting", sum);
if (process.env.DEVLOG) {
  const box = await p.locator(".edwin.ver").boundingBox();
  await p.screenshot({ path: "public/devlog/versions.jpg", type: "jpeg", quality: 85, clip: { x: Math.max(0, box.x - 300), y: Math.max(0, box.y - 60), width: box.width + 360, height: box.height + 120 } });
}
await p.locator(".edwin.ver .rm-b .b").click();
await p.waitForTimeout(800);
ok((await p.locator(".edwin.ver").count()) === 0, "venster dicht na Restore");
ok((await tempo())?.startsWith("90"), "tempo uit de versie", await tempo());
ok((await p.locator(".lane.trk[data-track]:not(.special)").count()) >= 3, "drie sporen");
const bk = (await log()).filter((x) => x.cmd === "project_backup_now");
ok(bk.length === 1 && bk[0].file === FILE && bk[0].bpm === 120, "eerst een versie van wat er stond (120)", JSON.stringify(bk));
await p.waitForFunction(() => !window.__makemusicSaving, null, { timeout: 10000 });
await p.waitForTimeout(1200);
let d = await disk();
ok(d.data.bpm === 90 && d.data.tracks.length === 3, "op schijf de versie", `${d.data.bpm} ${d.data.tracks.length}`);
const toast = await p.locator(".toasts").innerText().catch(() => "");
ok(/Restored the version of Yesterday 17:40/.test(toast), "melding", JSON.stringify(toast));

await p.locator(".tl").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
await p.keyboard.press(process.platform === "darwin" ? "Meta+Z" : "Control+Z");
await p.waitForTimeout(500);
ok((await tempo())?.startsWith("120"), "undo: weer 120", await tempo());
await p.waitForFunction(() => !window.__makemusicSaving, null, { timeout: 10000 });
await p.waitForTimeout(1200);
d = await disk();
ok(d.data.bpm === 120 && d.data.tracks.length === 1, "undo ook op schijf", `${d.data.bpm} ${d.data.tracks.length}`);

console.log(errs.length ? "paginafouten:\n" + errs.join("\n") : "geen paginafouten");
if (errs.length) fails++;
await b.close();
console.log(fails ? `${fails} FOUT` : "Versies: alles klopt.");
process.exit(fails ? 1 : 0);
