// Spot in een andere weergave (lijst punt 5): in de inspector Bars, Time of TC kiezen; start, eind en lengte staan dan
// als maat.tel.tick, m:ss.mmm of uu:mm:ss:ff, typen werkt in elke weergave, en de keuze blijft na herladen. Zonder geluid.
// node .qa-out/site/spotview.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/spotview.jpg)
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const BASE = process.argv[2] ?? "http://localhost:4027";
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
const SR = 44100, n = SR * 8, w = Buffer.alloc(44 + n * 2);
w.write("RIFF", 0); w.writeUInt32LE(36 + n * 2, 4); w.write("WAVE", 8); w.write("fmt ", 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
w.writeUInt32LE(SR, 24); w.writeUInt32LE(SR * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write("data", 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR) * 9000), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "te-")), "Take.wav"); writeFileSync(f, w);
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const mod = process.platform === "darwin" ? "Meta" : "Control";
const settle = () => p.waitForTimeout(400);
const head = (i) => p.locator(".lane.trk[data-track]:not(.special):not(.autolane) .hd").nth(i);
await head(0).click();
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
await p.waitForTimeout(2500);
const lane = (i) => p.locator(".lane.trk[data-track]:not(.special):not(.autolane) > .tl").nth(i);
const rgs = () => lane(0).locator(".clip.rg");
const L = await lane(0).boundingBox();
const r0 = await rgs().first().boundingBox();
const bpm = await p.evaluate(() => Number(document.querySelector(".tempobox")?.textContent?.match(/\d+(\.\d+)?/)?.[0] ?? 120));
const barW = r0.width / ((8 * bpm) / 240);
const len = Math.round(((8 * bpm) / 240) * 100) / 100;
const geo = async (loc) => (await loc.evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().x, e.getBoundingClientRect().width]))).map(([x, wd]) => [Math.round(((x - L.x) / barW) * 100) / 100, Math.round((wd / barW) * 100) / 100]).sort((a, b) => a[0] - b[0]);
// Het project zoals het bewaard is (lokaal, IndexedDB), na het opslaan.
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};
const bars = (d) => d.sections.reduce((s, x) => s + x.bars.length, 0);
const select = async (a, z) => {
  const r = await rgs().first().boundingBox();
  await p.mouse.move(L.x + barW * a + 2, r.y + r.height * 0.3);
  await p.mouse.down();
  await p.mouse.move(L.x + barW * z - 2, r.y + r.height * 0.3, { steps: 8 });
  await p.mouse.up();
  await settle();
};

const pickR = async () => { const c = await rgs().first().boundingBox(); await p.mouse.click(c.x + 30, c.y + c.height - 8); await settle(); };
await pickR();
await p.keyboard.press("i");
await settle();
const field = (k) => p.locator(`.spotp input[data-spot="${k}"]`);
const viewBtn = (name) => p.locator(".spotp .spview button", { hasText: name });
ok("drie knoppen", (await p.locator(".spotp .spview button").count()) === 3);
ok("standaard maten", /^\d+\.\d+\.\d{3}$/.test(await field("start").inputValue()), await field("start").inputValue());
await viewBtn("Time").click();
await settle();
ok("tijd", /^\d+:\d{2}\.\d{3}$/.test(await field("start").inputValue()) && /^\d+:\d{2}\.\d{3}$/.test(await field("length").inputValue()), `${await field("start").inputValue()} ${await field("length").inputValue()}`);
await viewBtn("TC").click();
await settle();
ok("timecode", /^\d{2}:\d{2}:\d{2}:\d{2}$/.test(await field("start").inputValue()), await field("start").inputValue());
// Typen in timecode: 00:00:04:00 (4 s) als begin.
await field("start").click();
await field("start").fill("00:00:04:00");
await p.keyboard.press("Enter");
await settle();
ok("getypte timecode staat er", (await field("start").inputValue()) === "00:00:04:00", await field("start").inputValue());
if (process.env.DEVLOG) await p.locator(".spotp").screenshot({ path: "public/devlog/spotview.jpg", quality: 85 });
// Na herladen nog steeds TC.
await p.waitForTimeout(2500);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2500);
await pickR();
if (!(await p.locator(".spotp").count())) { await p.keyboard.press("i"); await settle(); }
ok("na herladen TC", (await p.locator(".spotp .spview button.on").innerText()) === "TC", await p.locator(".spotp .spview button.on").innerText().catch(() => "-"));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
