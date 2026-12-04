// Tab (stap 3 van docs/notatie.md): tab onder de notatie aanzetten, snaar en fret zoals verify-tab.ts ze rekent, een
// noot naar een andere snaar (Alt+Shift+pijl), een fret typen (ook twee cijfers), klikken op een lege snaar, alleen
// tab, capo, en alles na herladen. Zonder geluid.
// node .qa-out/site/tab.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/tab.jpg)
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

// C4 D4 E4 op tel 0, 1, 2 in de piano roll.
const lane0 = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
await p.mouse.dblclick(lane0.x + 10, lane0.y + lane0.height - 8);
await p.waitForTimeout(700);
const g = await p.locator(".proll .prgrid").boundingBox();
const rowY = (pitch) => g.y + (127 - pitch) * 12 + 6;
const beatX = (beat) => g.x + beat * 40;
await p.mouse.move(beatX(0) + 3, rowY(60));
await p.mouse.down();
await p.mouse.move(beatX(1) - 1, rowY(60), { steps: 5 });
await p.mouse.up();
await settle();
for (const [beat, pitch] of [[1, 62], [2, 64]]) {
  await p.mouse.click(beatX(beat) + 3, rowY(pitch));
  await settle();
}
await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);

const tabMenu = async () => {
  await p.locator(".proll.score .dh button", { hasText: /^Tab$/ }).click();
  await settle();
};
const pick = async (row, label) => {
  await p.locator(".ctxmenu .choice", { hasText: row }).locator("button", { hasText: new RegExp(`^${label}$`) }).click();
  await settle();
};
const tabs = () => p.evaluate(() => [...document.querySelectorAll(".proll.score .tabn")].map((t) => {
  const r = t.getBoundingClientRect();
  return { id: t.dataset.id, tab: t.dataset.tab, x: r.x + r.width / 2, y: r.y + r.height / 2, on: t.classList.contains("on"), focus: t.classList.contains("focus") };
}).sort((a, c) => a.x - c.x));
const heads = () => p.evaluate(() => [...document.querySelectorAll(".proll.score .head")].map((h) => ({ n: h.dataset.n, x: h.getBoundingClientRect().x })).sort((a, c) => a.x - c.x).map((h) => h.n));

ok("zonder tab geen getallen", (await p.locator(".proll.score .tabn").count()) === 0);
await tabMenu();
await pick("Tab", "With notation");
let ts = await tabs();
// Met de hand: C4 op de B-snaar fret 1, D4 fret 3, E4 de hoge E open (zo min mogelijk verschuiven).
ok("C4 D4 E4: 2/1 2/3 1/0", JSON.stringify(ts.map((t) => t.tab)) === '["2/1","2/3","1/0"]', JSON.stringify(ts.map((t) => t.tab)));
ok("notatie staat er nog boven", JSON.stringify(await heads()) === '["C4","D4","E4"]');
ok("zes snaren", (await p.evaluate(() => document.querySelectorAll(".proll.score .scline")[1]?.getAttribute("d").split("M").length - 1)) === 6);

// D4 naar een lagere snaar: G-snaar fret 7, zelfde toon.
await p.mouse.click(ts[1].x, ts[1].y);
await settle();
await p.keyboard.press("Alt+Shift+ArrowDown");
await settle();
ts = await tabs();
ok("Alt+Shift+pijl omlaag: D4 op 3/7", ts[1].tab === "3/7" && JSON.stringify(await heads()) === '["C4","D4","E4"]', ts[1].tab);

// Een fret typen: 5 op de G-snaar is C4; 1 en 2 snel na elkaar is fret 12, G4.
await p.keyboard.press("5");
await settle();
ts = await tabs();
ok("5 typen: 3/5 en de noot wordt C4", ts[1].tab === "3/5" && (await heads())[1] === "C4", `${ts[1].tab} ${(await heads())[1]}`);
await p.keyboard.press("1");
await p.keyboard.press("2");
await settle();
ts = await tabs();
ok("1 2 typen: fret 12, G4", ts[1].tab === "3/12" && (await heads())[1] === "G4", `${ts[1].tab} ${(await heads())[1]}`);

// Klik op de lage E-snaar in de tweede maat: een open E2.
const lowE = await p.evaluate(() => {
  const ln = document.querySelectorAll(".proll.score .scline")[1].getBoundingClientRect();
  const bar = [...document.querySelectorAll(".proll.score .scbar")][0].getBoundingClientRect();
  return { x: bar.x + 30, y: ln.y + ln.height };
});
await p.mouse.click(lowE.x, lowE.y - 0.5);
await settle();
ts = await tabs();
ok("klik op de lage E-snaar: 6/0, E2", ts.length === 4 && ts[3].tab === "6/0" && ts[3].focus && (await heads())[3] === "E2", JSON.stringify(ts.map((t) => t.tab)));
await p.keyboard.press("3");
await settle();
ok("3 typen: G2", (await tabs())[3].tab === "6/3" && (await heads())[3] === "G2", (await heads()).join());
if (process.env.DEVLOG) {
  await p.keyboard.press("Escape");
  await p.mouse.click(10, 10);
  await settle();
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/tab.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/tab.jpg");
}

// Capo 2: de C4 zonder eigen keuze gaat naar de G-snaar fret 3 (de B-snaar begint nu op C#).
await tabMenu();
await pick("Capo", "2");
ts = await tabs();
ok("capo 2: C4 op 3/3", ts[0].tab === "3/3", JSON.stringify(ts.map((t) => t.tab)));
await tabMenu();
await pick("Capo", "0");

// Alleen tab: geen notenkoppen, wel getallen.
await tabMenu();
await pick("Tab", "Tab only");
ok("alleen tab: geen koppen, vier getallen", (await p.locator(".proll.score .head").count()) === 0 && (await tabs()).length === 4);
// Ritme eronder (stap 5): vier kwarten met een heel steeltje; rusten: tel 4 van maat 1, dan een kwart en een halve in maat 2.
const rh = await p.evaluate(() => ({
  stems: [...document.querySelectorAll(".proll.score .scstem[data-dur]")].map((s) => s.dataset.dur),
  rests: [...document.querySelectorAll(".proll.score .rest[data-rest]")].map((s) => s.dataset.rest),
}));
ok("alleen tab: steeltjes van vier kwarten", JSON.stringify(rh.stems) === '["1","1","1","1"]', JSON.stringify(rh.stems));
ok("alleen tab: rusten 1, 1, 2", JSON.stringify(rh.rests.slice(0, 3)) === '["1","1","2"]', JSON.stringify(rh.rests));

// Herladen: alleen tab, eigen snaar en fret blijven.
await p.waitForTimeout(1200);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
if (!(await p.locator(".proll.score").count())) {
  const lane = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
  await p.mouse.dblclick(lane.x + 10, lane.y + lane.height - 8);
  await p.waitForTimeout(700);
}
ts = await tabs();
ok("na herladen dezelfde tab", JSON.stringify(ts.map((t) => t.tab)) === '["2/1","3/12","1/0","6/3"]', JSON.stringify(ts.map((t) => t.tab)));
await tabMenu();
await pick("Tab", "Off");
ok("tab uit", (await p.locator(".proll.score .tabn").count()) === 0 && (await p.locator(".proll.score .head").count()) === 4);

// Beeld voor de devlog: alleen tab met een riff in achtsten en zestienden in maat 3.
if (process.env.DEVLOG) {
  await p.locator(".proll .dh button", { hasText: "Piano roll" }).click();
  await settle();
  const gg = await p.locator(".proll .prgrid").boundingBox();
  const ry = (pitch) => gg.y + (127 - pitch) * 12 + 6;
  const bx = (beat) => gg.x + beat * 40;
  const put = async (beat, pitch, len) => {
    await p.mouse.move(bx(beat) + 2, ry(pitch));
    await p.mouse.down();
    await p.mouse.move(bx(beat + len) - 1, ry(pitch), { steps: 4 });
    await p.mouse.up();
    await settle();
  };
  for (const [k, pitch] of [52, 55, 59, 55].entries()) await put(8 + k * 0.5, pitch, 0.5);
  for (const [k, pitch] of [64, 62, 60, 59].entries()) await put(10 + k * 0.25, pitch, 0.25);
  await put(11, 57, 0.75);
  await put(11.75, 59, 0.25);
  await p.locator(".proll .dh button", { hasText: "Score" }).click();
  await settle();
  await tabMenu();
  await pick("Tab", "Tab only");
  await p.mouse.click(10, 10);
  await settle();
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/tabrhythm.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/tabrhythm.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
