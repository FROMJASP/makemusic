// Regions stap 8 (docs/regions-ux.md): tijd invoegen en weghalen over het hele stuk. Een region, een MIDI-blok en
// de maten van het stuk schuiven mee; elke bewerking is één undo-stap; zonder selectie vraagt invoegen het aantal maten.
// node .qa-out/site/timeedit.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/timeedit.jpg)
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
await p.mouse.dblclick(L1.x + barW * 3 + 10, L1.y + L1.height - 8);
await p.waitForTimeout(600);
await p.getByRole("button", { name: "×", exact: true }).last().click().catch(() => {});
await settle();
const mcs = () => lane(1).locator(".clip.mc");
const mc0 = await geo(mcs());
ok("blok op maat 3", mc0.length === 1 && mc0[0][0] === 3, JSON.stringify(mc0));
const before = bars(await saved());

// 1. Selectie maat 1 tot 2 (de selectie wordt hele maten), tijd invoegen: region in tweeën, rechterdeel een maat later.
await select(1, 2);
await p.keyboard.press(`${mod}+i`);
await settle();
const g1 = await geo(rgs());
ok("invoegen: region geknipt en geschoven", JSON.stringify(g1) === JSON.stringify([[0, 1], [2, Math.round((len - 1) * 100) / 100]]), JSON.stringify(g1));
ok("invoegen: blok schuift", (await geo(mcs()))[0]?.[0] === 4, JSON.stringify(await geo(mcs())));
const d1 = await saved();
ok("invoegen: stuk een maat langer", bars(d1) === before + 1, `${before} -> ${bars(d1)}`);
// 2. Eén undo zet alles terug.
await p.keyboard.press(`${mod}+z`);
await settle();
ok("undo: één region", (await rgs().count()) === 1);
ok("undo: blok terug", (await geo(mcs()))[0]?.[0] === 3);
ok("undo: lengte terug", bars(await saved()) === before);
// 3. Weghalen zonder selectie: een melding, niets weg.
await p.keyboard.press("Escape");
await settle();
await p.mouse.click(L.x + barW * 0.5, (await p.locator(".rulers.bottom").first().boundingBox()).y + 6);
await settle();
await p.keyboard.press(`${mod}+Shift+Backspace`);
await settle();
const toast = (await p.locator(".toasts").allInnerTexts()).join(" ");
ok("weghalen zonder selectie: melding", /bars to remove/i.test(toast) && (await rgs().count()) === 1, toast);
// 4. Maat 1 tot 2 weghalen: de region verliest een maat, het blok schuift naar 2.
await select(1, 2);
await p.keyboard.press(`${mod}+Shift+Backspace`);
await settle();
const g4 = await geo(rgs());
ok("weghalen: region een maat korter", JSON.stringify(g4) === JSON.stringify([[0, 1], [1, Math.round((len - 2) * 100) / 100]]), JSON.stringify(g4));
ok("weghalen: blok naar 2", (await geo(mcs()))[0]?.[0] === 2, JSON.stringify(await geo(mcs())));
ok("weghalen: stuk een maat korter", bars(await saved()) === before - 1);
await p.keyboard.press(`${mod}+z`);
await settle();
ok("undo weghalen", (await rgs().count()) === 1 && (await geo(mcs()))[0]?.[0] === 3);
// 5. Invoegen zonder selectie vraagt het aantal: 2 maten op de cursor (maat 3).
await p.keyboard.press("Escape");
await p.mouse.click(L.x + barW * 3, (await p.locator(".rulers.bottom").first().boundingBox()).y + 6);
await settle();
await p.keyboard.press(`${mod}+i`);
await settle();
const dlg = p.locator(".ask input.asktext").first();
await dlg.fill("2");
await p.keyboard.press("Enter");
await settle();
ok("invoegen op de cursor: blok naar 5", (await geo(mcs()))[0]?.[0] === 5, JSON.stringify(await geo(mcs())));
const g5 = await geo(rgs());
ok("invoegen op de cursor: region in tweeën", g5.length === 2 && g5[1][0] === 5, JSON.stringify(g5));
// 6. In het macOS-menu en het regionmenu.
const menu = await p.evaluate(() => document.body.innerText.includes("Insert time"));
await rgs().first().click({ button: "right" });
await settle();
const items = (await p.locator(".ctxmenu").allInnerTexts()).join(" ");
ok("regionmenu heeft Insert time en Remove time", /Insert time/.test(items) && /Remove time/.test(items), menu ? "" : "");
await p.keyboard.press("Escape");
if (process.env.DEVLOG) {
  // Terug naar één region, dan twee maten invoegen: de lege maten blijven geselecteerd.
  await p.keyboard.press(`${mod}+z`);
  await settle();
  await p.evaluate(() => document.querySelectorAll(".toasts button").forEach((x) => x.click()));
  await select(1, 2);
  await p.keyboard.press(`${mod}+i`);
  await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelectorAll(".toasts button").forEach((x) => x.click()));
  await p.waitForTimeout(300);
  await p.screenshot({ path: "public/devlog/timeedit.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 520 } });
}
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
