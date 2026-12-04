// Slip op drumblokken (lijst punt 4): met Alt+Cmd in het midden van een patroonblok slepen schuift het patroon binnen
// dezelfde randen; het blok blijft staan, één undo-stap. Zonder geluid.
// node .qa-out/site/drumslip.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/drumslip.jpg)
import { chromium } from "playwright";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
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
const lane = p.locator(".lane.trk[data-track]:not(.special) > .tl").first();
await p.locator(".lane.trk[data-track]:not(.special) .instbtn").first().click().catch(() => {});
await settle(300);
if (!(await p.locator(".ctxmenu button", { hasText: /^Drums/ }).count())) {
  // Zonder instrumentknop: eerst een MIDI-blok, dan komt de knop.
  await p.keyboard.press("Escape");
  const lb = await lane.boundingBox();
  await p.mouse.dblclick(lb.x + 10, lb.y + lb.height - 8);
  await settle(700);
  if (await p.locator(".proll").count()) await p.locator(".proll .dh button[title='Close']").click();
  await p.locator(".lane.trk[data-track]:not(.special) .instbtn").first().click();
}
await p.locator(".ctxmenu button", { hasText: /^Drums/ }).click();
await settle(800);
await p.keyboard.press("Escape");
await p.locator(".drumed .dh button[title='Close'], .drumed button[aria-label='Close']").first().click().catch(() => {});
await settle();
const dc = lane.locator(".clip.dc:not(.mc)").first();
ok("patroonblok", (await dc.count()) === 1);
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};
const clip = async () => Object.values((await saved()).drumClips ?? {}).flat()[0];
const c0 = await clip();
const box = await dc.boundingBox();
const barW = box.width / c0.bars;
// Raster 1 maat; het patroon is 1 maat: slepen over een kwart maat met Alt (vrij) en Cmd (slip).
await p.keyboard.down("Alt");
await p.keyboard.down(mod);
await p.mouse.move(box.x + box.width / 2, box.y + box.height - 6);
await p.mouse.down();
await p.mouse.move(box.x + box.width / 2 + barW * 0.25, box.y + box.height - 6, { steps: 8 });
await p.mouse.up();
await p.keyboard.up(mod);
await p.keyboard.up("Alt");
await settle();
const c1 = await clip();
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/drumslip.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 380 } });
ok("blok blijft staan", c1.start === c0.start && c1.bars === c0.bars, JSON.stringify([c0.start, c0.bars, c1.start, c1.bars]));
ok("patroon geschoven", Math.abs(((c1.offset ?? 0) - (c0.offset ?? 0) + 4) % 1 - 0.75) < 0.02, String(c1.offset));
await p.keyboard.press(`${mod}+z`);
await settle();
const c2 = await clip();
ok("undo", (c2.offset ?? 0) === (c0.offset ?? 0), String(c2.offset));
// Zonder toetsen gewoon verplaatsen (geen slip).
await p.mouse.move(box.x + box.width / 2, box.y + box.height - 6);
await p.mouse.down();
await p.mouse.move(box.x + box.width / 2 + barW, box.y + box.height - 6, { steps: 8 });
await p.mouse.up();
await settle();
const c3 = await clip();
ok("zonder toetsen: verplaatst", c3.start === c0.start + 1 && (c3.offset ?? 0) === (c0.offset ?? 0), JSON.stringify([c3.start, c3.offset]));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
