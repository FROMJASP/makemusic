// Waarschuwingsvoortekens en schuine strepen (stap 10 van docs/notatie.md): F#4 in maat 1 en F4 in maat 2 geeft een
// herstellingsteken tussen haakjes; / zet gekozen noten als schuine strepen op de middelste lijn (en terug), ook via het
// menu, en het blijft na herladen. Zonder geluid.
// node .qa-out/site/cautionary.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/cautionary.jpg)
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
// Maat 1: F#4 G4 (stijgend, dus F#), C E G als akkoord op tel 3 en D op tel 4; maat 2: F4.
await put(0, 66, 1);
await put(1, 67, 1);
for (const pitch of [60, 64, 67]) await put(2, pitch, 1);
await put(3, 62, 1);
await put(4, 65, 1);
await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);

const caut = () => p.evaluate(() => [...document.querySelectorAll(".proll.score [data-caut]")].map((t) => t.textContent));
ok("één herstellingsteken tussen haakjes", JSON.stringify(await caut()) === JSON.stringify([""]), JSON.stringify(await caut()));
const f4 = await p.evaluate(() => {
  const h = document.querySelector('.proll.score .head[data-n="F4"]');
  const a = document.querySelector(".proll.score [data-caut]");
  return h && a ? h.getBoundingClientRect().x - a.getBoundingClientRect().right : -99;
});
ok("de haakjes staan vlak voor de F4", f4 > 0 && f4 < 8, `${f4.toFixed(1)} px`);

const clickHead = async (n, opts = {}, nth = 0) => {
  const pt = await p.evaluate(([n, nth]) => {
    const h = [...document.querySelectorAll(`.proll.score .head[data-n="${n}"]`)].sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x)[nth];
    const m = h.getScreenCTM();
    const x = Number(h.getAttribute("x")) + 5;
    const y = Number(h.getAttribute("y"));
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
  }, [n, nth]);
  await p.mouse.click(pt.x, pt.y, opts);
  await settle();
};
const slashes = () => p.evaluate(() => [...document.querySelectorAll('.proll.score .head[data-slash="1"]')].map((h) => h.dataset.n).sort());
// Het akkoord en de D kiezen en / drukken.
await clickHead("C4");
await p.keyboard.down("Shift");
await clickHead("E4");
await clickHead("G4", {}, 1);
await clickHead("D4");
await p.keyboard.up("Shift");
await p.keyboard.press("/");
await settle();
ok("/ zet ze als strepen", JSON.stringify(await slashes()) === JSON.stringify(["C4", "D4", "E4", "G4"]), JSON.stringify(await slashes()));
const mid = await p.evaluate(() => {
  const ys = [...document.querySelectorAll('.proll.score .head[data-slash="1"]')].map((h) => Number(h.getAttribute("y")));
  return [...new Set(ys)];
});
ok("allemaal op de middelste lijn (y 90)", JSON.stringify(mid) === "[90]", JSON.stringify(mid));
// De F#4 als streep telt niet mee: hier niet gekozen, dus de waarschuwing blijft.
ok("waarschuwing blijft", (await caut()).length === 1);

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
ok("na herladen nog strepen", (await slashes()).length === 4, JSON.stringify(await slashes()));

if (process.env.DEVLOG) {
  await p.locator(".proll.score .scbody").focus();
  await p.keyboard.press("Escape");
  await settle();
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/cautionary.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/cautionary.jpg");
}

// Via het menu terug naar gewone noten: rechtsklik op een streep, Rhythm slashes uit.
const first = await p.evaluate(() => {
  const h = document.querySelector('.proll.score .head[data-slash="1"]');
  const m = h.getScreenCTM();
  const x = Number(h.getAttribute("x")) + 10;
  const y = Number(h.getAttribute("y"));
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
});
await p.mouse.click(first.x, first.y);
await settle();
await p.mouse.click(first.x, first.y, { button: "right" });
await settle();
await p.locator(".ctxmenu button", { hasText: "Rhythm slashes" }).click();
await settle();
ok("menu zet het hele akkoord terug", JSON.stringify(await slashes()) === '["D4"]', JSON.stringify(await slashes()));

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
