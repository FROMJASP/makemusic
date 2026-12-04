// Arranger-spoor (docs/arranger.md): de delen als blokken op een eigen liniaal. Chorus voor Verse slepen verhuist alles
// erin (region, MIDI-blok, maten); Cmd-slepen kopieert; het menu haalt een deel weg en het gat sluit; dubbelklik
// hernoemt. Elke handeling één undo-stap. Zonder geluid.
// node .qa-out/site/arranger.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/arranger.jpg)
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

// Een MIDI-blok op een tweede spoor op maat 3.
await head(0).click();
await p.keyboard.press(`${mod}+Shift+n`);
await settle();
const L1 = await lane(1).boundingBox();
await p.mouse.dblclick(L1.x + barW * 5 + 10, L1.y + L1.height - 8);
await p.waitForTimeout(600);
await p.getByRole("button", { name: "×", exact: true }).last().click().catch(() => {});
await settle();
const mcs = () => lane(1).locator(".clip.mc");
const mc0 = await geo(mcs());
ok("blok op maat 5", mc0.length === 1 && mc0[0][0] === 5, JSON.stringify(mc0));
const before = bars(await saved());

// De liniaal Arranger aanzetten (rechtsklik op een liniaal).
const rb = await p.locator(".rulers.bottom").first().boundingBox();
await p.mouse.click(L.x + barW * 2, rb.y + rb.height / 2, { button: "right" });
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^Arranger$/ }).click();
await settle();
const blks = p.locator(".arrblk:not(.ghost)");
// Een nieuw project heeft één deel: knippen op maat 4 (rechtsklik op het blok daar).
ok("één blok", (await blks.count()) === 1, String(await blks.count()));
const b0 = await blks.nth(0).boundingBox();
await p.mouse.click(L.x + barW * 4, b0.y + b0.height / 2, { button: "right" });
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^Split here$/ }).click();
await settle();
ok("twee blokken", (await blks.count()) === 2, String(await blks.count()));
// Het tweede deel (vanaf 4) nog eens op 8, zodat het eind een eigen deel heeft.
await p.mouse.click(L.x + barW * 8, b0.y + b0.height / 2, { button: "right" });
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^Split here$/ }).click();
await settle();
ok("drie blokken", (await blks.count()) === 3, String(await blks.count()));
const names = async () => (await blks.allInnerTexts()).map((x) => x.trim());
const n0 = await names();
const drag = async (i, toX, keys = []) => {
  const bb = await blks.nth(i).boundingBox();
  for (const k of keys) await p.keyboard.down(k);
  await p.mouse.move(bb.x + 10, bb.y + bb.height / 2);
  await p.mouse.down();
  await p.mouse.move(toX, bb.y + bb.height / 2, { steps: 10 });
  await p.mouse.up();
  for (const k of keys) await p.keyboard.up(k);
  await settle();
};
// Het deel van maat 4 tot 8 naar het begin: slepen tot zijn begin op maat 0 ligt.
await drag(1, L.x + 4);
ok("volgorde", JSON.stringify(await names()) === JSON.stringify([n0[1], n0[0], n0[2]]), JSON.stringify(await names()));
ok("MIDI-blok mee naar 1", (await geo(mcs()))[0]?.[0] === 1, JSON.stringify(await geo(mcs())));
ok("region mee naar 4", (await geo(rgs()))[0]?.[0] === 4, JSON.stringify(await geo(rgs())));
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/arranger.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 400 } });
await p.keyboard.press(`${mod}+z`);
await settle();
ok("undo: terug", JSON.stringify(await names()) === JSON.stringify(n0) && (await geo(mcs()))[0]?.[0] === 5, JSON.stringify(await names()));
// Het eerste deel met Cmd naar het eind (maat 16): een kopie, vier delen, de region nog een keer op 16.
await drag(0, L.x + barW * 16 + 12, [mod]);
ok("kopie: vier blokken", (await blks.count()) === 4, String(await blks.count()));
ok("kopie: region op 0 en 16", JSON.stringify((await geo(rgs())).map((g) => g[0])) === "[0,16]", JSON.stringify(await geo(rgs())));
ok("kopie: stuk 20 maten", bars(await saved()) === 20);
// Het tweede deel (4 tot 8, met het MIDI-blok) weg via het menu: wat erna komt sluit aan, de kopie naar 12.
await blks.nth(1).click({ button: "right" });
await settle(300);
await p.locator(".ctxmenu button", { hasText: /^Delete section$/ }).click();
await settle();
ok("weg: drie blokken", (await blks.count()) === 3);
ok("weg: MIDI-blok weg, region op 0 en 12", (await mcs().count()) === 0 && JSON.stringify((await geo(rgs())).map((g) => g[0])) === "[0,12]", JSON.stringify(await geo(rgs())));
// Hernoemen met dubbelklik.
await blks.nth(0).dblclick();
await settle(300);
await p.locator(".ask input.asktext").fill("Intro");
await p.keyboard.press("Enter");
await settle();
ok("hernoemd", (await names())[0] === "Intro", JSON.stringify(await names()));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
