// Regions stap 2 (docs/regions-ux.md): fadevorm kiezen in het menu, buigen met het wiel, de lijn op het
// canvas volgt de vorm, crossfade gelijk vermogen of gelijke versterking, automatische crossfade bij
// overlap, alles bewaard na herladen. Zonder geluid.
// node .qa-out/site/fades.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/fades.jpg)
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
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR) * 14000 * Math.exp(-((i / SR) % 0.5) * 7)), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "fades-")), "Take.wav"); writeFileSync(f, w);
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
// Verder inzoomen, zodat een fade breed genoeg is om te meten.
const tl0 = await p.locator(".lane.trk[data-track]:not(.special) .tl").first().boundingBox();
await p.mouse.move(tl0.x + 20, tl0.y + 20);
await p.keyboard.down("Control");
for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(120); }
await p.keyboard.up("Control");
await p.evaluate(() => { document.querySelector(".edit").scrollLeft = 0; });
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
await p.waitForTimeout(2500);
await p.evaluate(() => { document.querySelector(".edit").scrollLeft = 0; for (const t of document.querySelectorAll(".tl")) t.scrollLeft = 0; });
await p.waitForTimeout(500);
const rg = (i = 0) => p.locator(".lane.trk[data-track]:not(.special) .tl .clip.rg").nth(i);
const away = async () => { await p.mouse.move(5, 5); await p.waitForTimeout(300); };
const menuOn = async (i) => {
  const r = await rg(i).boundingBox();
  await p.mouse.click(r.x + r.width / 2, r.y + r.height - 8, { button: "right" });
  await p.waitForTimeout(300);
};
const choice = (label) => p.locator(".ctxmenu .choice", { hasText: label });
const picked = async (label) => (await choice(label).locator("button.on").allInnerTexts())[0] ?? null;
// Helderheid van het canvas op een plek in de region (0 tot 255).
const lum = (x, y) => p.evaluate(([x, y]) => {
  for (const c of document.querySelectorAll(".lanecv canvas")) {
    const b = c.getBoundingClientRect();
    if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
    const dpr = c.width / b.width;
    const d = c.getContext("2d").getImageData(Math.round((x - b.left) * dpr), Math.round((y - b.top) * dpr), 1, 1).data;
    return (d[0] + d[1] + d[2]) / 3;
  }
  return null;
}, [x, y]);

// Een fade in van ~120 px: de greep linksboven naar rechts slepen.
let r = await rg().boundingBox();
await p.mouse.move(r.x + Math.min(200, r.width / 2), r.y + r.height - 6);
await p.waitForTimeout(200);
const fh = await p.locator(".clip.rg .fh.l").first().boundingBox();
await p.mouse.move(fh.x + 4, fh.y + 4);
await p.mouse.down();
await p.mouse.move(fh.x + 124, fh.y + 4, { steps: 10 });
await p.mouse.up();
await away();
await menuOn(0);
ok("menu: Fade in recht", (await picked("Fade in")) === "Lin", String(await picked("Fade in")));
// Een plek op driekwart van de hoogte, halverwege de fade: onder een rechte lijn (licht), boven een exponentiële (donker).
r = await rg().boundingBox();
const px = r.x + 60, py = r.y + 3 + (r.height - 6) * 0.78;
await p.keyboard.press("Escape");
await away();
const linLum = await lum(px, py);
await menuOn(0);
await choice("Fade in").locator("button", { hasText: /^Exp$/ }).click();
await away();
const expLum = await lum(px, py);
ok("exponentieel: de lijn zakt (donkerder onder het midden)", expLum !== null && linLum !== null && expLum < linLum - 8, `${linLum} -> ${expLum}`);
await menuOn(0);
ok("menu: Fade in Exp", (await picked("Fade in")) === "Exp");
await p.keyboard.press("Escape");

// Wiel boven de fade (bovenste helft): buigen, dan is het geen voorinstelling meer.
await p.mouse.move(r.x + 40, r.y + 14);
await p.mouse.wheel(0, 100);
await p.waitForTimeout(400);
await away();
await menuOn(0);
ok("wiel buigt: geen voorinstelling meer", (await picked("Fade in")) === null, String(await picked("Fade in")));
await choice("Fade in").locator("button", { hasText: /^S$/ }).click();
await away();

// Knippen in het midden en een crossfade (Mod+F): gelijk vermogen is de standaard.
r = await rg().boundingBox();
await p.mouse.click(r.x + r.width / 2, r.y + r.height - 8);
await p.keyboard.press("ControlOrMeta+e");
await p.waitForTimeout(400);
ok("geknipt: twee regions", (await p.locator(".lane.trk[data-track]:not(.special) .tl .clip.rg").count()) === 2);
const r2 = await rg(1).boundingBox();
await p.mouse.click(r2.x + r2.width / 2, r2.y + r2.height - 8);
await p.keyboard.press("ControlOrMeta+f");
await p.waitForTimeout(400);
await away();
await menuOn(1);
ok("crossfade: gelijk vermogen", (await picked("Crossfade")) === "Equal power", String(await picked("Crossfade")));
await choice("Crossfade").locator("button", { hasText: "Equal gain" }).click();
await away();
await menuOn(1);
ok("crossfade: gelijke versterking", (await picked("Crossfade")) === "Equal gain");
// Automatische crossfade aanzetten, dan crossfade weghalen en de rechter over de linker schuiven.
await p.locator(".ctxmenu button", { hasText: /^Auto crossfade/ }).click();
await p.waitForTimeout(300);
await menuOn(1);
await p.locator(".ctxmenu button", { hasText: /^Remove crossfade/ }).click();
await p.waitForTimeout(300);
await menuOn(1);
ok("auto aan, crossfade weg", (await choice("Crossfade").count()) === 0 && (await p.locator(".ctxmenu button.checked", { hasText: /Auto crossfade/ }).count()) === 1);
await p.keyboard.press("Escape");
await p.keyboard.down("Alt");
const r3 = await rg(1).boundingBox();
await p.mouse.move(r3.x + r3.width / 2, r3.y + r3.height - 8);
await p.mouse.down();
await p.mouse.move(r3.x + r3.width / 2 - 60, r3.y + r3.height - 8, { steps: 8 });
await p.mouse.up();
await p.keyboard.up("Alt");
await p.waitForTimeout(400);
await away();
await menuOn(1);
// De laatst gekozen soort (Equal gain) geldt ook voor de automatische.
ok("over de linker geschoven: crossfade, laatst gekozen soort", (await picked("Crossfade")) === "Equal gain", String(await picked("Crossfade")));
await p.keyboard.press("Escape");
if (process.env.DEVLOG) {
  const a = await rg(0).boundingBox();
  await p.mouse.move(a.x + 30, a.y + a.height / 2);
  await p.waitForTimeout(300);
  const e = await p.locator(".edit").boundingBox();
  await p.screenshot({ path: "public/devlog/fades.jpg", type: "jpeg", quality: 88, clip: { x: a.x - 2, y: a.y - 6, width: Math.min(900, e.x + e.width - a.x + 20), height: a.height + 12 } });
}

// Na herladen: S-curve op de eerste en de crossfade blijven.
await p.waitForTimeout(1500);
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2500);
await away();
await menuOn(0);
ok("na herladen: Fade in S", (await picked("Fade in")) === "S", String(await picked("Fade in")));
ok("na herladen: auto crossfade aan", (await p.locator(".ctxmenu button.checked", { hasText: /Auto crossfade/ }).count()) === 1);
await p.keyboard.press("Escape");
await menuOn(1);
ok("na herladen: crossfade blijft", (await picked("Crossfade")) === "Equal gain");
await p.screenshot({ path: ".qa-out/site/fades.png" });
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles goed");
process.exit(fails ? 1 : 0);
