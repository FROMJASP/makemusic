// Regions stap 1 (docs/regions-ux.md): fadegrepen bij aanwijzen, gedimd geluid buiten de rand tijdens
// bijsnijden, snaplijn over alle sporen en een label met plek en lengte tijdens slepen. Zonder geluid.
// node .qa-out/site/regions1.mjs [basis-url]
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
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR) * 9000 * (0.3 + 0.7 * ((i / SR) % 1))), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "rg1-")), "Take.wav"); writeFileSync(f, w);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
await p.waitForTimeout(2500);
if (process.env.DEVLOG) {
  // Inzoomen (Ctrl/Cmd + wiel boven de tijdlijn) voor een groter beeld.
  const tl = await p.locator(".lane.trk[data-track]:not(.special) .tl").first().boundingBox();
  await p.mouse.move(tl.x + 20, tl.y + 20);
  await p.keyboard.down("Control");
  for (let i = 0; i < 3; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(120); }
  await p.keyboard.up("Control");
  await p.waitForTimeout(800);
  await p.evaluate(() => { document.querySelector(".edit").scrollLeft = 0; });
  await p.waitForTimeout(300);
  await p.mouse.move(5, 5);
}
const rgL = p.locator(".lane.trk[data-track]:not(.special) .tl .clip.rg").first();
let rg = await rgL.boundingBox();
ok("region staat er", !!rg, JSON.stringify(rg));
const state = () => p.evaluate(() => ({
  ghost: document.querySelectorAll(".rgghost").length,
  ghostCv: document.querySelector(".rgghost canvas")?.width ?? 0,
  snap: document.querySelectorAll(".rgsnap").length,
  tag: document.querySelector(".rgtag") ? [...document.querySelectorAll(".rgtag span")].map((x) => x.textContent).join(" | ") : null,
}));

// Zonder muis geen grepen, met de muis erop wel.
await p.mouse.move(rg.x + rg.width / 2, rg.y - 30);
await p.waitForTimeout(200);
ok("geen fadegrepen zonder muis", (await p.locator(".clip.rg .fh").count()) === 0);
await p.mouse.move(rg.x + rg.width / 2, rg.y + rg.height - 6);
await p.waitForTimeout(200);
ok("twee fadegrepen bij aanwijzen", (await p.locator(".clip.rg .fh").count()) === 2);

// Fade in: de linkergreep 40 px naar rechts. Label in ms, geen snaplijn.
const fh = await p.locator(".clip.rg .fh.l").boundingBox();
await p.mouse.move(fh.x + 4, fh.y + 4);
await p.mouse.down();
await p.mouse.move(fh.x + 44, fh.y + 4, { steps: 6 });
let st = await state();
ok("fade: label in ms", /^\d+ ms$/.test(st.tag ?? ""), JSON.stringify(st));
ok("fade: geen snaplijn", st.snap === 0);
await p.mouse.up();
await p.waitForTimeout(400);
st = await state();
ok("na loslaten geen label", st.tag === null && st.snap === 0, JSON.stringify(st));
// Na de fade staat de greep verder naar rechts.
await p.mouse.move(rg.x + rg.width / 2, rg.y + rg.height - 6);
await p.waitForTimeout(200);
const fh2 = await p.locator(".clip.rg .fh.l").boundingBox();
ok("greep staat op het eind van de fade", fh2.x > fh.x + 30, `${fh.x} -> ${fh2.x}`);

// Bijsnijden: rechterrand een flink stuk naar links, en tijdens slepen het hele bestand gedimd.
rg = await rgL.boundingBox();
await p.mouse.move(rg.x + rg.width - 3, rg.y + rg.height - 10);
await p.mouse.down();
await p.mouse.move(rg.x + rg.width * 0.5, rg.y + rg.height - 10, { steps: 8 });
await p.waitForTimeout(400);
st = await state();
ok("bijsnijden: gedimd bestand erachter", st.ghost === 1 && st.ghostCv > 0, JSON.stringify(st));
ok("bijsnijden: snaplijn", st.snap === 1);
ok("bijsnijden: label met plek en lengte", /^\d+\.\d+(\.\d+)? \| [\d.]+ s$/.test(st.tag ?? ""), st.tag);
const ghostBox = await p.locator(".rgghost").boundingBox();
ok("gedimd stuk zo lang als het bestand", Math.abs(ghostBox.width - rg.width) < 3, `${ghostBox.width} vs ${rg.width}`);
const snapBox = await p.locator(".rgsnap").boundingBox();
const edit = await p.locator(".edit").boundingBox();
ok("snaplijn over de hele tijdlijn", snapBox.height > edit.height - 2, `${snapBox.height} / ${edit.height}`);
await p.screenshot({ path: ".qa-out/site/regions1-trim.png" });
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/regions-trim.jpg", type: "jpeg", quality: 88, clip: { x: edit.x, y: edit.y, width: 760, height: 160 } });
await p.mouse.up();
await p.waitForTimeout(400);
st = await state();
ok("na loslaten weg", st.ghost === 0 && st.snap === 0 && st.tag === null, JSON.stringify(st));
const rgT = await rgL.boundingBox();
ok("region korter", rgT.width < rg.width * 0.8, `${rg.width} -> ${rgT.width}`);

// Verplaatsen: label met de plek.
await p.mouse.move(rgT.x + rgT.width / 2, rgT.y + rgT.height - 8);
await p.mouse.down();
await p.mouse.move(rgT.x + rgT.width / 2 + 200, rgT.y + rgT.height - 8, { steps: 8 });
st = await state();
ok("verplaatsen: label met maat.tel", /^\d+\.\d+(\.\d+)?$/.test(st.tag ?? "") && st.tag !== "1.1", st.tag);
ok("verplaatsen: snaplijn, geen gedimd bestand", st.snap === 1 && st.ghost === 0);
await p.mouse.up();

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles goed");
process.exit(fails ? 1 : 0);
