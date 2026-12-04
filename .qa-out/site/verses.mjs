// Coupletten en verlengstrepen (notatielijst 3 stap 2): "_" laat een lettergreep aanhouden over de noot erna, pijl omlaag
// typt hetzelfde begin in het volgende couplet. Op G4 G4 A4 G4: couplet 1 "Love" over twee noten, "me" "too" (L o v e _
// m e spatie t o o: na "_" gaat het typen verder op de derde noot), couplet 2 "Oh my dar-ling".
// Zonder geluid. node .qa-out/site/verses.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/verses.jpg)
import { chromium } from "playwright";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const settle = () => p.waitForTimeout(450);

const lane0 = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
await p.mouse.dblclick(lane0.x + 10, lane0.y + lane0.height - 8);
await p.waitForTimeout(700);
const g = await p.locator(".proll .prgrid").boundingBox();
const rowY = (pitch) => g.y + (127 - pitch) * 12 + 6;
const beatX = (beat) => g.x + beat * 40;
const put = async (beat, pitch, len) => {
  await p.mouse.move(beatX(beat) + 2, rowY(pitch));
  await p.mouse.down();
  await p.mouse.move(beatX(beat + len) - 1, rowY(pitch), { steps: 5 });
  await p.mouse.up();
  await settle();
};
for (const [k, pitch] of [67, 67, 69, 67].entries()) await put(k, pitch, 1);
await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);
const clickHead = async (n) => {
  const pt = await p.evaluate((n) => {
    const h = [...document.querySelectorAll(`.proll.score .head[data-n="${n}"]`)].sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x)[0];
    const m = h.getScreenCTM();
    const x = Number(h.getAttribute("x")) + 5;
    const y = Number(h.getAttribute("y"));
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
  }, n);
  await p.mouse.click(pt.x, pt.y);
  await settle();
};
const verse = (v) => p.evaluate((v) => [...document.querySelectorAll(`.proll.score .sclyr[data-verse="${v}"]`)]
  .sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x).map((d) => d.textContent).join(" "), v);
const keys = async (ks) => { for (const k of ks) await p.keyboard.press(k === " " ? "Space" : k); await settle(); };

await clickHead("G4");
await p.keyboard.press("l");
await settle();
await keys(["L", "o", "v", "e", "_", "m", "e", " ", "t", "o", "o", "Enter"]);
ok("couplet 1", (await verse(1)) === "Love me too", await verse(1));
const ext = await p.evaluate(() => [...document.querySelectorAll(".proll.score .sclyrext")].map((e) => e.dataset.ext));
ok("verlengstreep van Love over de tweede noot", JSON.stringify(ext) === JSON.stringify(["1:0-1"]), JSON.stringify(ext));
// De streep begint rechts van "Love" en eindigt na de kop van de tweede noot (voor "me").
const geo = await p.evaluate(() => {
  const e = document.querySelector(".proll.score .sclyrext").getBoundingClientRect();
  const love = [...document.querySelectorAll(".proll.score .sclyr")].find((t) => t.textContent === "Love").getBoundingClientRect();
  const me = [...document.querySelectorAll(".proll.score .sclyr")].find((t) => t.textContent === "me").getBoundingClientRect();
  const h2 = [...document.querySelectorAll('.proll.score .head[data-n="G4"]')].map((h) => h.getBoundingClientRect()).sort((a, c) => a.x - c.x)[1];
  return { a: e.left - love.right, b: e.right - h2.right, c: me.left - e.right };
});
ok("streep van na Love tot na de tweede kop", geo.a >= 0 && geo.a < 6 && Math.abs(geo.b) < 3 && geo.c > 0, JSON.stringify(geo));

// Couplet 2: L op de eerste noot, pijl omlaag, Oh spatie my spatie dar - ling Enter.
await clickHead("G4");
await p.keyboard.press("l");
await settle();
ok("L opent couplet 1 met Love_", (await p.locator(".proll.score .sclyrin").inputValue()) === "Love_");
await keys(["ArrowDown"]);
ok("pijl omlaag: leeg veld in couplet 2", (await p.locator(".proll.score .sclyrin").inputValue()) === "");
await keys(["O", "h", " ", "m", "y", " ", "d", "a", "r", "-", "l", "i", "n", "g", "Enter"]);
ok("couplet 2", (await verse(2)) === "Oh my dar ling", await verse(2));
ok("couplet 1 bleef", (await verse(1)) === "Love me too", await verse(1));
const lay = await p.evaluate(() => {
  const y = (v) => document.querySelector(`.proll.score .sclyr[data-verse="${v}"]`).getBoundingClientRect().y;
  const nums = [...document.querySelectorAll(".proll.score .sclyr.hy")].map((t) => t.textContent).filter((t) => t !== "-");
  const hy = [...document.querySelectorAll(".proll.score .sclyr.hy")].filter((t) => t.textContent === "-").length;
  return { d: y(2) - y(1), nums, hy };
});
ok("couplet 2 onder couplet 1", lay.d > 10, String(lay.d));
ok("nummers 1. en 2.", JSON.stringify(lay.nums.sort()) === JSON.stringify(["1.", "2."]), JSON.stringify(lay.nums));
ok("één streepje (dar-ling)", lay.hy === 1, String(lay.hy));

await p.waitForTimeout(1200);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
if (!(await p.locator(".proll.score").count())) {
  const lane = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
  await p.mouse.dblclick(lane.x + 10, lane.y + lane.height - 8);
  await p.waitForTimeout(700);
}
await p.evaluate(() => document.fonts.ready);
ok("na herladen beide coupletten", (await verse(1)) === "Love me too" && (await verse(2)) === "Oh my dar ling", `${await verse(1)} / ${await verse(2)}`);

if (process.env.DEVLOG) {
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/verses.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 900), height: box.height } });
  console.log("beeld: public/devlog/verses.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
