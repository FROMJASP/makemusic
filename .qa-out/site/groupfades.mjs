// Bewerkgroepen en fades: twee sporen met audio in een groep met "Edit together". Een fade-in slepen op het ene lid
// geeft het andere lid dezelfde fade op dezelfde plek in de tijd, zonder eerst te klikken. Zonder geluid.
// node .qa-out/site/groupfades.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/groupfades.jpg)
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const BASE = process.argv[2] ?? "http://localhost:4027";
const SR = 44100, n = SR * 6, w = Buffer.alloc(44 + n * 2);
w.write("RIFF", 0); w.writeUInt32LE(36 + n * 2, 4); w.write("WAVE", 8); w.write("fmt ", 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
w.writeUInt32LE(SR, 24); w.writeUInt32LE(SR * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write("data", 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR) * 9000), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "gf-")), "Take.wav"); writeFileSync(f, w);
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); localStorage.removeItem("ohmydaw-mouse"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const settle = (ms = 400) => p.waitForTimeout(ms);
const mod = process.platform === "darwin" ? "Meta" : "Control";
const heads = () => p.locator(".lane.trk[data-track]:not(.special):not(.autolane):not(.isgroup) .hd");
const lanes = p.locator(".lane.trk[data-track]:not(.special):not(.autolane):not(.isgroup) > .tl");
await heads().first().click();
await p.keyboard.press(`${mod}+Shift+n`);
await settle();
for (const i of [0, 1]) {
  await heads().nth(i).click();
  await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
  await p.waitForTimeout(2000);
}
ok("twee regions", (await lanes.nth(0).locator(".clip.rg").count()) === 1 && (await lanes.nth(1).locator(".clip.rg").count()) === 1);
await heads().nth(0).click();
await heads().nth(1).click({ modifiers: ["Shift"] });
await p.keyboard.press(`${mod}+g`);
await settle();
await p.keyboard.press("Enter");
await settle();
await p.locator(".lane.trk.isgroup .hd").first().click({ button: "right" });
await settle(300);
await p.locator(".ctxmenu button, .ctxmenu .item").filter({ hasText: "Edit together" }).first().dispatchEvent("click");
await settle();
await p.mouse.click(5, 600);
await settle();
// Fade-in op het eerste lid: de linkergreep 60 px naar rechts.
const rg = await lanes.nth(0).locator(".clip.rg").first().boundingBox();
await p.mouse.move(rg.x + rg.width / 2, rg.y + rg.height - 6);
await settle(200);
const fh = await lanes.nth(0).locator(".clip.rg .fh.l").first().boundingBox();
await p.mouse.move(fh.x + 4, fh.y + 4);
await p.mouse.down();
await p.mouse.move(fh.x + 64, fh.y + 4, { steps: 8 });
await p.mouse.up();
await settle(1500);
const id = p.url().split("/").pop().split("?")[0];
const d = await p.evaluate((id) => new Promise((res) => {
  const rq = indexedDB.open("makemusic");
  rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
}), id);
const tids = (d.tracks ?? []).filter((t) => t.kind !== "group").map((t) => t.id);
const fades = tids.map((t) => (d.regions?.[t] ?? [])[0]?.fadeIn ?? 0);
ok("fade op het gesleepte lid", fades[0] > 0.1, JSON.stringify(fades));
ok("zelfde fade op het andere lid", Math.abs(fades[0] - fades[1]) < 1e-6, JSON.stringify(fades));
if (process.env.DEVLOG) { await p.mouse.move(5, 600); await settle(300); await p.screenshot({ path: "public/devlog/groupfades.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 420 } }); }
// Eén undo haalt beide weg.
await p.keyboard.press(`${mod}+z`);
await settle(1500);
const d2 = await p.evaluate((id) => new Promise((res) => {
  const rq = indexedDB.open("makemusic");
  rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
}), id);
const f2 = tids.map((t) => (d2.regions?.[t] ?? [])[0]?.fadeIn ?? 0);
ok("undo: beide terug", f2.every((x) => Math.abs(x - f2[0]) < 1e-6) && f2[0] < fades[0], JSON.stringify(f2));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
