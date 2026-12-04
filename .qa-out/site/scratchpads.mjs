// Scratch Pads (docs/scratchpads.md): een nieuwe pad via het menu van de linialen, tabs Song en Pad 1, een MIDI-blok in
// de pad, terug naar de song (region er, blok niet), "Copy to Pad 1" op de region, hernoemen, bewaard na herladen.
// node .qa-out/site/scratchpads.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/scratchpads.jpg)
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

const tabs = p.locator(".padtabs .padtab:not(.add)");
const tabNames = async () => (await tabs.allInnerTexts()).map((x) => x.trim());
const activeTab = async () => (await p.locator(".padtabs .padtab.on").innerText()).trim();
ok("geen tabs zonder pads", (await p.locator(".padtabs").count()) === 0);
const rb = await p.locator(".rulers.bottom").first().boundingBox();
await p.mouse.click(L.x + barW * 2, rb.y + rb.height / 2, { button: "right" });
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^New scratch pad/ }).click();
await settle();
ok("tabs", JSON.stringify(await tabNames()) === '["Song","Pad 1"]', JSON.stringify(await tabNames()));
ok("pad open", (await activeTab()) === "Pad 1");
ok("pad leeg", (await rgs().count()) === 0);
// Een MIDI-blok in de pad op maat 2.
const L0 = await lane(0).boundingBox();
await p.mouse.dblclick(L0.x + barW * 2 + 10, L0.y + L0.height - 8);
await settle(600);
await p.getByRole("button", { name: "×", exact: true }).last().click().catch(() => {});
await settle();
const mcs = () => lane(0).locator(".clip.mc");
ok("blok in de pad", (await mcs().count()) === 1);
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/scratchpads.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 360 } });
// Terug naar de song.
await tabs.filter({ hasText: "Song" }).click();
await settle();
ok("song: region terug, blok niet", (await rgs().count()) === 1 && (await mcs().count()) === 0);
// De region naar Pad 1 kopiëren.
const rr = await rgs().first().boundingBox();
await p.mouse.click(rr.x + 30, rr.y + rr.height - 8, { button: "right" });
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^Copy to Pad 1$/ }).click();
await settle();
await tabs.filter({ hasText: "Pad 1" }).click();
await settle();
ok("pad: blok en kopie van de region", (await mcs().count()) === 1 && (await rgs().count()) === 1, `${await mcs().count()} ${await rgs().count()}`);
// Undo van het wisselen: terug in de song.
await p.keyboard.press(`${mod}+z`);
await settle();
ok("undo wisselen", (await activeTab()) === "Song");
// Hernoemen via rechtsklik op de tab.
await tabs.filter({ hasText: "Pad 1" }).click({ button: "right" });
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^Rename/ }).click();
await settle(300);
await p.locator(".ask input.asktext").fill("Chorus idea");
await p.keyboard.press("Enter");
await settle();
ok("hernoemd", JSON.stringify(await tabNames()) === '["Song","Chorus idea"]', JSON.stringify(await tabNames()));
// Bewaard na herladen.
await p.waitForTimeout(2000);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2500);
ok("na herladen", JSON.stringify(await tabNames()) === '["Song","Chorus idea"]' && (await rgs().count()) === 1, JSON.stringify(await tabNames()));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
