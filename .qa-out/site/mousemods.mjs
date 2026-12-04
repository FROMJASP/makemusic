// Regions stap 9c (docs/regions-ux.md): muis per handeling. Met razor op Mod+Shift maakt Alt+Shift geen gebied meer en
// Mod+Shift wel; het sneltoetsenvenster toont de sectie Mouse. Zonder geluid.
// node .qa-out/site/mousemods.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/mousemods.jpg)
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

const razorDrag = async (a, z, laneFrom, laneTo, keys) => {
  const A = await lane(laneFrom).boundingBox();
  const Z = await lane(laneTo).boundingBox();
  for (const k of keys) await p.keyboard.down(k);
  await p.mouse.move(L.x + barW * a + 1, A.y + A.height / 2);
  await p.mouse.down();
  await p.mouse.move(L.x + barW * z - 1, Z.y + Z.height / 2, { steps: 8 });
  await p.mouse.up();
  for (const k of [...keys].reverse()) await p.keyboard.up(k);
  await settle();
};
// Razor op Mod+Shift, zoals iemand het in het venster zou zetten (zelfde opslag).
await p.evaluate(() => localStorage.setItem("ohmydaw-mouse", JSON.stringify({ razor: "Mod+Shift", razorAdd: "Alt" })));
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);
await razorDrag(1, 2, 0, 0, ["Alt", "Shift"]);
ok("Alt+Shift maakt nu geen gebied", (await p.locator(".razor").count()) === 0);
await p.keyboard.press("Escape");
await razorDrag(1, 2, 0, 0, [mod, "Shift"]);
ok("Mod+Shift wel", (await p.locator(".razor").count()) === 1);
await p.keyboard.press("Escape");
// Het venster: de sectie Mouse met de rij Razor area op Mod+Shift.
await p.keyboard.press(`${mod}+Slash`);
await p.waitForTimeout(800);
const sec = p.locator(".mousemods");
ok("sectie Mouse", (await sec.count()) === 1);
const txt = (await sec.innerText()).replace(/\s+/g, " ");
ok("razor toont Mod+Shift", /Razor area (⇧⌘|Ctrl\+Shift)/.test(txt), txt.slice(0, 200));
if (process.env.DEVLOG) { await sec.scrollIntoViewIfNeeded(); await sec.screenshot({ path: "public/devlog/mousemods.jpg", quality: 85 }); }
await p.evaluate(() => localStorage.removeItem("ohmydaw-mouse"));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
