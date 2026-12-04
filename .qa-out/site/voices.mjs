// Twee stemmen in de notatie (stap 6 van docs/notatie.md): vanzelf scheiden met de knop, V zet gekozen noten in de
// andere stem, het menu op een noot kiest Auto/1/2, en alles na herladen. Zonder geluid.
// node .qa-out/site/voices.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/voices.jpg)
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
// Een hele C4 met daarboven een halve A4 en een halve G4.
await put(0, 60, 4);
await put(0, 69, 2);
await put(2, 67, 2);
await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);

const heads = () => p.evaluate(() => [...document.querySelectorAll(".proll.score .head")]
  .map((h) => ({ n: h.dataset.n, v: h.dataset.voice, x: h.getBoundingClientRect().x, y: h.getBoundingClientRect().y }))
  .sort((a, c) => a.x - c.x || a.y - c.y));
// Klikken op de kop zelf (de plek van de tekst), niet op het midden van zijn lettervak.
const clickHead = async (n, opts = {}) => {
  const pt = await p.evaluate((n) => {
    const h = document.querySelector(`.proll.score .head[data-n="${n}"]`);
    const m = h.getScreenCTM();
    const x = Number(h.getAttribute("x")) + 5;
    const y = Number(h.getAttribute("y"));
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
  }, n);
  await p.mouse.click(pt.x, pt.y, opts);
  await settle();
};
const show = (hs) => hs.map((h) => `${h.n}:${h.v || "-"}`).join(" ");
let hs = await heads();
// Eén stem: de C4 stopt waar de G4 begint (een akkoord C4+A4, dan G4).
ok("één stem zonder scheiden", show(hs) === "A4:- C4:- G4:-", show(hs));

await p.locator(".proll.score .scvoices").click();
await settle();
hs = await heads();
ok("scheiden: A4 en G4 stem 1, C4 stem 2", show(hs) === "A4:1 C4:2 G4:1", show(hs));
const stems = await p.evaluate(() => {
  const c4 = [...document.querySelectorAll(".proll.score .head")].find((h) => h.dataset.n === "C4");
  return c4 ? c4.getBoundingClientRect().y : 0;
});
ok("de hele C4 heeft geen steeltje, maar staat onder", stems > hs[0].y);

// G4 kiezen en V: G4 naar stem 2, stem 1 krijgt een rust op tel 3.
await clickHead("G4");
await p.keyboard.press("v");
await settle();
hs = await heads();
ok("V: G4 naar stem 2", show(hs) === "A4:1 C4:2 G4:2", show(hs));
const restVoices = await p.evaluate(() => [...document.querySelectorAll(".proll.score .rest")].map((r) => r.dataset.voice));
ok("rust voor stem 1", restVoices.includes("1"), JSON.stringify(restVoices));

// Menu op G4: Voice Auto zet hem terug.
await clickHead("G4", { button: "right" });
await p.locator(".ctxmenu .choice", { hasText: "Voice" }).locator("button", { hasText: /^Auto$/ }).click();
await settle();
hs = await heads();
ok("menu Auto: G4 weer stem 1", show(hs) === "A4:1 C4:2 G4:1", show(hs));

// Eigen keuze: A4 naar stem 2 via het menu, dan herladen.
await clickHead("A4", { button: "right" });
await p.locator(".ctxmenu .choice", { hasText: "Voice" }).locator("button", { hasText: /^2$/ }).click();
await settle();
hs = await heads();
ok("menu 2: A4 stem 2", show(hs) === "A4:2 C4:2 G4:1", show(hs));
await p.waitForTimeout(1200);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
if (!(await p.locator(".proll.score").count())) {
  const lane = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
  await p.mouse.dblclick(lane.x + 10, lane.y + lane.height - 8);
  await p.waitForTimeout(700);
}
hs = await heads();
ok("na herladen dezelfde stemmen", show(hs) === "A4:2 C4:2 G4:1" && (await p.locator(".proll.score .scvoices.on").count()) === 1, show(hs));

// Beeld voor de devlog: in maat 2 een doorklinkende E3 met E4 G4 B4 G4 in achtsten erboven.
if (process.env.DEVLOG) {
  await p.locator(".proll .dh button", { hasText: "Piano roll" }).click();
  await settle();
  // Omlaag schuiven zodat E3 in beeld staat.
  const pr = await p.locator(".proll .prgrid").boundingBox();
  await p.mouse.move(pr.x + 300, 700);
  await p.mouse.wheel(0, 160);
  await settle();
  const gg = await p.locator(".proll .prgrid").boundingBox();
  const ry = (pitch) => gg.y + (127 - pitch) * 12 + 6;
  const bx = (beat) => gg.x + beat * 40;
  const put2 = async (beat, pitch, len) => {
    await p.mouse.move(bx(beat) + 2, ry(pitch));
    await p.mouse.down();
    await p.mouse.move(bx(beat + len) - 1, ry(pitch), { steps: 4 });
    await p.mouse.up();
    await settle();
  };
  await put2(4, 52, 4);
  await p.mouse.move(pr.x + 300, 700);
  await p.mouse.wheel(0, -160);
  await settle();
  const g2 = await p.locator(".proll .prgrid").boundingBox();
  for (const [k, pitch] of [64, 67, 71, 67, 64, 67, 71, 67].entries()) {
    const y = g2.y + (127 - pitch) * 12 + 6;
    const x = g2.x + (4 + k * 0.5) * 40;
    await p.mouse.move(x + 2, y);
    await p.mouse.down();
    await p.mouse.move(x + 19, y, { steps: 4 });
    await p.mouse.up();
    await settle();
  }
  await p.locator(".proll .dh button", { hasText: "Score" }).click();
  await settle();
  await p.locator(".proll.score .scbody").focus();
  await p.keyboard.press("Escape");
  await settle();
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/voices.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/voices.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
