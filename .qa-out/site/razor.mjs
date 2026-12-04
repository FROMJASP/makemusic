// Regions stap 9b (docs/regions-ux.md): razor-gebieden. Alt+Shift slepen maakt een gebied (over meer sporen als je
// verticaal sleept, met Mod erbij een extra gebied); Delete, Mod+E, Mod+C/V en Mod+D werken alleen daarop. Zonder geluid.
// node .qa-out/site/razor.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/razor.jpg)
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

const razorDrag = async (a, z, laneFrom, laneTo, add = false) => {
  const A = await lane(laneFrom).boundingBox();
  const Z = await lane(laneTo).boundingBox();
  await p.keyboard.down("Alt");
  await p.keyboard.down("Shift");
  if (add) await p.keyboard.down(mod);
  await p.mouse.move(L.x + barW * a + 1, A.y + A.height / 2);
  await p.mouse.down();
  await p.mouse.move(L.x + barW * z - 1, Z.y + Z.height / 2, { steps: 8 });
  await p.mouse.up();
  if (add) await p.keyboard.up(mod);
  await p.keyboard.up("Shift");
  await p.keyboard.up("Alt");
  await settle();
};
// Een tweede spoor met een MIDI-blok van maat 0 tot 1.
await head(0).click();
await p.keyboard.press(`${mod}+Shift+n`);
await settle();
const L1 = await lane(1).boundingBox();
await p.mouse.dblclick(L1.x + 10, L1.y + L1.height - 8);
await p.waitForTimeout(600);
await p.getByRole("button", { name: "×", exact: true }).last().click().catch(() => {});
await settle();
const mcs = () => lane(1).locator(".clip.mc");
// 1. Een gebied op spoor 1 van maat 1 tot 2, Delete: een gat in de region, het blok op spoor 2 blijft.
await razorDrag(1, 2, 0, 0);
ok("gebied getekend", (await p.locator(".razor").count()) === 1);
await p.keyboard.press("Delete");
await settle();
const g1 = await geo(rgs());
ok("wissen in het gebied", g1.length === 2 && g1[0][0] === 0 && g1[0][1] === 1 && g1[1][0] === 2, JSON.stringify(g1));
ok("blok blijft", (await mcs().count()) === 1);
await p.keyboard.press(`${mod}+z`);
await settle();
ok("undo", (await rgs().count()) === 1);
// 2. Twee gebieden (maat 0-1 op spoor 2, met Mod erbij maat 2-3 op spoor 1): Mod+E knipt op hun randen.
await razorDrag(0, 1, 1, 1);
await razorDrag(2, 3, 0, 0, true);
ok("twee gebieden", (await p.locator(".razor").count()) === 2);
await p.keyboard.press(`${mod}+e`);
await settle();
const g2 = await geo(rgs());
ok("knippen op de randen", g2.length === 3 && g2[1][0] === 2 && g2[2][0] === 3, JSON.stringify(g2));
ok("blok heel (gebied 0-1 valt op zijn randen)", (await mcs().count()) === 1, JSON.stringify(await geo(mcs())));
await p.keyboard.press(`${mod}+z`);
await settle();
// 3. Over beide sporen maat 0 tot 1, dupliceren: op beide sporen erachter, het gebied schuift mee.
await razorDrag(0, 1, 0, 1);
ok("over twee sporen", (await p.locator(".razor").count()) === 2);
await p.keyboard.press(`${mod}+d`);
await settle();
const g3 = await geo(rgs());
const m3 = await geo(mcs());
ok("dupliceren audio", g3.some((g) => g[0] === 1 && g[1] === 1), JSON.stringify(g3));
ok("dupliceren MIDI", m3.length === 2 && m3[1][0] === 1, JSON.stringify(m3));
const rz = await p.locator(".razor").evaluateAll((els) => els.map((e) => Math.round(parseFloat(e.style.left))));
ok("gebied schuift mee", rz.length === 2 && rz.every((x) => Math.abs(x - barW) < 2), JSON.stringify(rz));
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/razor.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 420 } });
await p.keyboard.press(`${mod}+z`);
await settle();
// 4. Kopiëren en plakken op de cursor: gebied maat 0-1 op spoor 1, Mod+C, klik op de liniaal bij maat 3, Mod+V.
await razorDrag(0, 1, 0, 0);
await p.keyboard.press(`${mod}+c`);
await head(0).click({ position: { x: 60, y: 8 } });
await p.mouse.click(L.x + barW * 3, (await p.locator(".rulers.bottom").first().boundingBox()).y + 6);
await settle();
ok("klik haalt het gebied weg", (await p.locator(".razor").count()) === 0);
await p.keyboard.press(`${mod}+v`);
await settle();
const g4 = await geo(rgs());
ok("plakken op maat 3", g4.some((g) => g[0] === 3 && g[1] === 1), JSON.stringify(g4));
// Esc haalt een gebied weg.
await razorDrag(1, 2, 0, 0);
await p.keyboard.press("Escape");
await settle();
ok("Esc", (await p.locator(".razor").count()) === 0);
// 5. Verslepen: gebied 0-1 op spoor 1, slepen vanuit maat 0,5 naar 2,5 (raster 1 maat): het stuk naar maat 2, een gat op 0-1.
await razorDrag(0, 1, 0, 0);
const A0 = await lane(0).boundingBox();
await p.mouse.move(L.x + barW * 0.5, A0.y + A0.height / 2);
await p.mouse.down();
await p.mouse.move(L.x + barW * 2.5, A0.y + A0.height / 2, { steps: 10 });
await p.mouse.up();
await settle();
const g5 = await geo(rgs());
ok("verslepen: gat op 0", !g5.some((g) => g[0] < 1), JSON.stringify(g5));
ok("verslepen: stuk op 2", g5.some((g) => g[0] === 2 && g[1] === 1), JSON.stringify(g5));
const rz5 = await p.locator(".razor").evaluateAll((els) => els.map((e) => Math.round(parseFloat(e.style.left))));
ok("verslepen: gebied mee", rz5.length === 1 && Math.abs(rz5[0] - 2 * barW) < 2, JSON.stringify(rz5));
await p.keyboard.press(`${mod}+z`);
await settle();
ok("verslepen: één undo", (await geo(rgs())).some((g) => g[0] === 0), JSON.stringify(await geo(rgs())));
await p.keyboard.press("Escape");
// 6. Automation: de banen open, punten op maat 1, 2 en 4, razor 1-3 op de baan, Delete: het punt op 2 weg.
await p.locator(".autotog").first().click();
await settle();
const al = p.locator(".lane.autolane > .tl").first();
const AL = await al.boundingBox();
for (const bar of [1, 2, 4]) {
  await p.mouse.click(AL.x + barW * bar, AL.y + AL.height * (bar === 2 ? 0.2 : 0.6));
  await settle(250);
}
const vol = async () => (await saved()).tracks?.[0]?.automation?.volume ?? [];
const v0 = await vol();
ok("drie punten", v0.length === 3, JSON.stringify(v0));
await p.keyboard.down("Alt");
await p.keyboard.down("Shift");
await p.mouse.move(AL.x + barW * 1 + 2, AL.y + AL.height / 2);
await p.mouse.down();
await p.mouse.move(AL.x + barW * 3 - 2, AL.y + AL.height / 2, { steps: 8 });
await p.mouse.up();
await p.keyboard.up("Shift");
await p.keyboard.up("Alt");
await settle();
ok("gebied op de automation-baan", (await al.locator(".razor").count()) === 1);
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/razor-auto.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 460 } });
await p.keyboard.press("Delete");
await settle();
const v1 = await vol();
ok("punt op 2 weg, 1 en 4 blijven", !v1.some((x) => Math.abs(x.at - 2) < 1e-6) && v1.some((x) => Math.abs(x.at - 1) < 1e-6) && v1.some((x) => Math.abs(x.at - 4) < 1e-6), JSON.stringify(v1));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
