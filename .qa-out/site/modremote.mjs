// Modulatoren in het losse Mix-venster (docs/modulators.md): een LFO op pan in het hoofdvenster, en de pan-knop van
// dezelfde strook in het Mix-venster (New Mix window) draait mee met de cursor (-0,8 op een kwart maat, +0,8 op driekwart). Zonder geluid.
// node .qa-out/site/modremote.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/modremote.jpg)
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
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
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
// Het project zoals het bewaard is (lokaal, IndexedDB), na het opslaan.
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};

await p.keyboard.press(`${mod}+Alt+m`);
await settle();
const win = p.locator(".modwin");
ok("venster open", (await win.count()) === 1);
await win.locator("button", { hasText: "+ LFO" }).click();
ok("wacht op een knop", /Touch a control/.test(await win.innerText()));
const knob = p.locator(".lane.trk[data-track]:not(.special) .knob").first();
const kb = await knob.boundingBox();
await p.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2);
await p.mouse.down();
await p.mouse.up();
await settle();
const txt = async () => (await win.innerText()).replace(/\s+/g, " ");
ok("LFO op pan", /Guitar: Pan/.test(await txt()) && /LFO/.test(await txt()), (await txt()).slice(0, 160));
const modsOf = async () => (await saved()).tracks?.[0]?.mods ?? [];
let m = await modsOf();
ok("bewaard", m.length === 1 && m[0].target === "pan" && m[0].kind === "lfo", JSON.stringify(m));
await win.locator('input[type="range"]').first().fill("-0.8");
await settle();
m = await modsOf();
ok("diepte", Math.abs(m[0]?.depth + 0.8) < 1e-6, JSON.stringify(m[0]));
// De knop laat de modulatie zien: met de cursor op een kwart maat staat hij op -0,8 (links), op driekwart op +0,8.
const rb = await p.locator(".rulers.bottom").first().boundingBox();
const angle = async () => Number(/rotate\((-?[\d.]+)/.exec((await knob.locator("line").first().getAttribute("transform")) ?? "")?.[1] ?? NaN);
await p.keyboard.down("Alt");
await p.mouse.click(L.x + barW * 0.25, rb.y + rb.height / 2);
await p.keyboard.up("Alt");
await settle();
const a1 = await angle();
await p.keyboard.down("Alt");
await p.mouse.click(L.x + barW * 0.75, rb.y + rb.height / 2);
await p.keyboard.up("Alt");
await settle();
const a2 = await angle();
ok("knop beweegt mee", Math.abs(a1 + 108) < 3 && Math.abs(a2 - 108) < 3, `${a1} ${a2}`);
// Het losse Mix-venster: dezelfde strook, dezelfde stand.
const song = p.url().split("/").pop().split("?")[0];
const r = await ctx.newPage();
r.on("pageerror", (e) => console.log("FOUT los venster", e.message));
await r.goto(`${BASE}/studio/window?song=${song}&win=mix-2`, { waitUntil: "networkidle" });
await r.waitForSelector(".mixer .strip", { timeout: 15000 });
await r.addStyleTag({ content: "nextjs-portal{display:none!important}" });
const strip = r.locator(".mixer .strip", { has: r.locator(".plate span", { hasText: /^Guitar$/ }) }).first();
const rAngle = async () => Number(/rotate\((-?[\d.]+)/.exec((await strip.locator(".knob line").first().getAttribute("transform")) ?? "")?.[1] ?? NaN);
const cursorAt = async (bar) => {
  await p.bringToFront();
  await p.keyboard.down("Alt");
  await p.mouse.click(L.x + barW * bar, rb.y + rb.height / 2);
  await p.keyboard.up("Alt");
  await r.waitForTimeout(800);
};
await cursorAt(0.25);
const r1 = await rAngle();
await cursorAt(0.75);
const r2 = await rAngle();
if (process.env.DEVLOG) {
  await r.setViewportSize({ width: 900, height: 700 });
  await r.waitForTimeout(500);
  await r.screenshot({ path: "public/devlog/modremote.jpg", type: "jpeg", quality: 82 });
}
ok("los venster: knop draait mee", Math.abs(r1 + 108) < 3 && Math.abs(r2 - 108) < 3, `${r1} ${r2}`);
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
