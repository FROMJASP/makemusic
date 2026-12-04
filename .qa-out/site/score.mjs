// Notatie (stap 2 van docs/notatie.md): wisselen tussen piano roll en notatie, spelling en voortekens zoals ze in
// verify-notation.ts staan, een noot zetten door te klikken, slepen over de toonladder, pijltjes, lengte met een
// cijfer, anders spellen via het menu, weghalen, en alles na herladen. Zonder geluid.
// node .qa-out/site/score.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/score.jpg)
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

// Vier noten in de piano roll: C4, C#4, D4, C#4 op tel 0 tot 3 (een tel lang).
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
for (const [beat, pitch] of [[1, 61], [2, 62], [3, 61]]) {
  await p.mouse.click(beatX(beat) + 3, rowY(pitch));
  await settle();
}

// Naar de notatie.
await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
ok("notatie open", (await p.locator(".proll.score .scbody svg").count()) === 1);
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
await p.evaluate(() => document.fonts.ready);
const heads = () => p.evaluate(() => [...document.querySelectorAll(".proll.score .head")].map((h) => {
  // De kop staat op zijn y (de lijn of ruimte); het vak van de tekst is veel hoger dan de kop zelf.
  const r = h.getBoundingClientRect();
  const svg = h.ownerSVGElement.getBoundingClientRect();
  return { id: h.dataset.id, n: h.dataset.n, acc: h.dataset.acc, x: r.x + 6, y: svg.y + Number(h.getAttribute("y")), on: h.classList.contains("on") };
}).sort((a, c) => a.x - c.x));
let hs = await heads();
ok("spelling C C# D C#", JSON.stringify(hs.map((h) => h.n)) === '["C4","C#4","D4","C#4"]', JSON.stringify(hs.map((h) => h.n)));
ok("kruis alleen de eerste keer in de maat", JSON.stringify(hs.map((h) => h.acc)) === '["","#","",""]', JSON.stringify(hs.map((h) => h.acc)));
ok("hulplijn onder de C", (await p.locator(".proll.score .scledger").count()) >= 3);
ok("vier kwartnoten: vier stokken, geen waardestrepen", (await p.locator(".proll.score .scstem").count()) === 4 && (await p.locator(".proll.score .scbeam").count()) === 0);

// Een noot zetten in de tweede maat: klik op de bovenste lijn (F5) een stukje na de maatstreep.
const bar1 = await p.evaluate(() => {
  const bl = [...document.querySelectorAll(".proll.score .scbar")][0].getBoundingClientRect();
  const lines = document.querySelector(".proll.score .scline").getBoundingClientRect();
  return { x: bl.x, top: lines.y };
});
await p.mouse.click(bar1.x + 27, bar1.top + 0.5);
await settle();
hs = await heads();
ok("klik op de bovenste lijn zet een F5", hs.length === 5 && hs[4].n === "F5" && hs[4].on, JSON.stringify(hs.map((h) => h.n)));

// Slepen: een stap omhoog (5 px) maakt van F5 een G5.
await p.mouse.move(hs[4].x, hs[4].y);
await p.mouse.down();
await p.mouse.move(hs[4].x, hs[4].y - 5, { steps: 4 });
await p.mouse.up();
await settle();
hs = await heads();
ok("slepen een stap omhoog: G5", hs[4].n === "G5", hs[4].n);

// Pijltjes: omlaag is een stap, Alt een halve toon.
await p.keyboard.press("ArrowDown");
await settle();
ok("pijl omlaag: F5", (await heads())[4].n === "F5");
await p.keyboard.press("Alt+ArrowUp");
await settle();
hs = await heads();
ok("Alt+pijl omhoog: F#5 met kruis", hs[4].n === "F#5" && hs[4].acc === "#", JSON.stringify(hs[4]));

// Lengte: 6 maakt er een halve van.
await p.keyboard.press("6");
await settle();
ok("6 is een halve noot", await p.evaluate(() => [...document.querySelectorAll(".proll.score .head")].some((h) => h.textContent === "")));

// Anders spellen via het menu: F# als Gb.
hs = await heads();
await p.mouse.click(hs[4].x, hs[4].y, { button: "right" });
await settle();
await p.locator(".ctxmenu").getByText("Spell as Gb", { exact: true }).click();
await settle();
hs = await heads();
ok("menu: F# wordt Gb", hs[4].n === "Gb5" && hs[4].acc === "b", JSON.stringify(hs[4]));

// Achtsten: 4 zet de lengte, dan drie noten erachter op de tel en de halve tel; ze krijgen een waardestreep.
await p.keyboard.press("4");
await settle();
for (const [dq, dy] of [[0.5, 5], [1, 10], [1.5, 15]]) {
  await p.mouse.click(bar1.x + 27 + dq * 64, bar1.top + 0.5 + dy);
  await settle();
}
hs = await heads();
ok("achtsten: E5 D5 C5 na de Gb", JSON.stringify(hs.slice(5).map((h) => h.n)) === '["E5","D5","C5"]', JSON.stringify(hs.map((h) => h.n)));
ok("achtsten krijgen een waardestreep", (await p.locator(".proll.score .scbeam").count()) >= 2, String(await p.locator(".proll.score .scbeam").count()));
if (process.env.DEVLOG) {
  await p.mouse.click(10, 10);
  await settle();
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/score.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/score.jpg");
}

// De achtsten weer weg: Shift-klik kiest ze samen.
hs = await heads();
await p.mouse.click(hs[5].x, hs[5].y);
await p.keyboard.down("Shift");
await p.mouse.click(hs[6].x, hs[6].y);
await p.mouse.click(hs[7].x, hs[7].y);
await p.keyboard.up("Shift");
await p.keyboard.press("Delete");
await settle();
ok("drie gekozen achtsten samen weg", (await heads()).length === 5);

// Weghalen met Delete.
hs = await heads();
await p.mouse.click(hs[4].x, hs[4].y);
await p.keyboard.press("Delete");
await settle();
ok("Delete haalt de noot weg", (await heads()).length === 4);

// Herladen: notatie staat er nog en de spelling is gelijk.
await p.waitForTimeout(1200);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
if (!(await p.locator(".proll.score").count())) {
  const lane = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
  await p.mouse.dblclick(lane.x + 10, lane.y + lane.height - 8);
  await p.waitForTimeout(700);
}
ok("na herladen weer de notatie", (await p.locator(".proll.score").count()) === 1);
hs = await heads();
ok("na herladen dezelfde noten", JSON.stringify(hs.map((h) => h.n)) === '["C4","C#4","D4","C#4"]', JSON.stringify(hs.map((h) => h.n)));

// Terug naar de piano roll.
await p.locator(".proll .dh button", { hasText: "Piano roll" }).click();
await settle();
ok("terug naar de piano roll", (await p.locator(".proll .prgrid").count()) === 1 && (await p.locator(".proll.score").count()) === 0);

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
