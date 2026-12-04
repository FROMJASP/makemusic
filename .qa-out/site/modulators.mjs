// Modulatoren (docs/modulators.md): Mod+Alt+M opent het venster, "+ LFO" en dan de pan-knop van een spoor aanraken
// zet een LFO op pan; vorm, snelheid en diepte zijn te zetten en staan in het project; weghalen en undo. Zonder geluid.
// node .qa-out/site/modulators.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/modulators.jpg)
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
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/modknob.jpg", quality: 85, clip: { x: 0, y: 0, width: 1440, height: 420 } });
await p.keyboard.down("Alt");
await p.mouse.click(L.x + barW * 0.75, rb.y + rb.height / 2);
await p.keyboard.up("Alt");
await settle();
const a2 = await angle();
ok("knop beweegt mee", Math.abs(a1 + 108) < 3 && Math.abs(a2 - 108) < 3, `${a1} ${a2}`);
// Een envelope op het volume: de fader aanraken.
await win.locator("button", { hasText: "+ Envelope" }).click();
const fader = p.locator(".lane.trk[data-track]:not(.special) .mfader").first();
const fb = await fader.boundingBox();
await p.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
await p.mouse.down();
await p.mouse.up();
await settle();
m = await modsOf();
ok("envelope op volume", m.length === 2 && m[1].target === "volume" && m[1].kind === "env", JSON.stringify(m.map((x) => [x.target, x.kind])));
// De fader laat de envelope zien (elke kwart maat, -6 dB, aanzet 10 ms, uitklinken 200 ms; bij 120 is een maat 2 s):
// op maat 0,05 (0,1 s) staat hij op -6 * (1 - 0,09 / 0,2) = -3,3 dB, op maat 0,2 (0,4 s) weer op 0 dB.
const faderAt = async (bar) => {
  await p.keyboard.down("Alt");
  await p.mouse.click(L.x + barW * bar, rb.y + rb.height / 2);
  await p.keyboard.up("Alt");
  await settle();
  return Number(await fader.locator(".knob").first().evaluate((e) => getComputedStyle(e).getPropertyValue("--p")));
};
const f1 = await faderAt(0.05);
const f2 = await faderAt(0.2);
ok("fader beweegt mee", Number.isFinite(f1) && Number.isFinite(f2) && f1 < f2 - 0.01, `${f1} ${f2}`);
if (process.env.DEVLOG) await win.screenshot({ path: "public/devlog/modulators.jpg", quality: 85 });
await win.locator(".modrow button[aria-label='Remove']").first().click();
await settle();
ok("weg", (await modsOf()).length === 1);
await p.keyboard.press(`${mod}+z`);
await settle();
ok("undo", (await modsOf()).length === 2);
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
