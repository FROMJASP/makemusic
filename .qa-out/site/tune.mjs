// Toonhoogtecorrectie (docs/pitchcorrect.md): Tune als effect op een region (REGION FX) en in het insertmenu; het venster
// toont Key en Scale als namen, de schuiven zetten de waarde. De worklet laadt zonder fouten. Zonder geluid.
// node .qa-out/site/tune.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/tune.jpg)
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

const errors = [];
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const rr = await rgs().first().boundingBox();
await p.mouse.click(rr.x + 30, rr.y + rr.height - 8, { button: "right" });
await settle(300);
await p.locator(".ctxmenu .choice button", { hasText: /^Tune$/ }).first().click();
await settle(600);
const win = p.locator(".fxwin");
ok("venster open", (await win.count()) === 1);
const txt = async () => (await win.innerText()).replace(/\s+/g, " ");
ok("Key C, Scale Chromatic", /Key C\b/.test(await txt()) && /Scale Chromatic/.test(await txt()), (await txt()).slice(0, 160));
const sliders = win.locator('input[type="range"]');
await sliders.nth(1).focus();
await p.keyboard.press("End");
await settle();
await sliders.nth(0).focus();
for (let i = 0; i < 9; i++) await p.keyboard.press("ArrowRight");
await settle();
ok("A Minor", /Key A\b/.test(await txt()) && /Scale Minor/.test(await txt()), (await txt()).slice(0, 160));
if (process.env.DEVLOG) await p.evaluate(() => document.querySelectorAll(".toasts button").forEach((x) => x.click()));
if (process.env.DEVLOG) await win.screenshot({ path: "public/devlog/tune.jpg", quality: 85 });
const d = await saved();
const fx = Object.values(d.regions ?? {}).flat()[0]?.fx?.chain?.[0];
ok("bewaard in de region", fx?.type === "tune" && fx.params.key === 9 && fx.params.scale === 2, JSON.stringify(fx?.params));
ok("geen fouten in de console", !errors.some((e) => /tune|worklet/i.test(e)), errors.join(" | ").slice(0, 200));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
