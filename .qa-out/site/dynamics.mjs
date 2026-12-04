// Dynamiek in de notatie (stap 7 van docs/notatie.md): even harde noten geven geen tekens, het menu Dynamic op een
// noot zet de aanslag en dus het teken, een oplopende rij wordt een crescendo, de knop mf zet de tekens uit, en alles
// blijft na herladen. Zonder geluid.
// node .qa-out/site/dynamics.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/dynamics.jpg)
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
// C4 D4 E4 F4 in kwarten, allemaal even hard.
for (const [k, pitch] of [60, 62, 64, 65].entries()) await put(k, pitch, 1);
await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);

const marks = () => p.evaluate(() => [...document.querySelectorAll(".proll.score .dyn")]
  .sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x).map((d) => d.dataset.dyn).join(" "));
const pins = () => p.evaluate(() => [...document.querySelectorAll(".proll.score .schair")].map((d) => d.dataset.pin).join(" "));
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
const dynamic = async (n, value, shift) => {
  if (shift) {
    await p.keyboard.down("Shift");
    for (const s of shift) await clickHead(s);
    await p.keyboard.up("Shift");
  }
  await clickHead(n, { button: "right" });
  await p.locator(".ctxmenu .choice", { hasText: "Dynamic" }).locator("button", { hasText: new RegExp(`^${value}$`) }).click();
  await settle();
};

ok("even hard: geen tekens", (await marks()) === "", await marks());

// C4 en D4 p, E4 en F4 f.
await clickHead("C4");
await dynamic("D4", "p", ["D4"]);
await clickHead("E4");
await dynamic("F4", "f", ["F4"]);
ok("p en f", (await marks()) === "p f", await marks());
ok("geen haarspeld", (await pins()) === "", await pins());

// D4 mp en E4 mf: p mp mf f loopt op, een crescendo van p naar f.
await dynamic("D4", "mp");
await dynamic("E4", "mf");
ok("crescendo van p naar f", (await marks()) === "p f" && (await pins()) === "cresc", `${await marks()} | ${await pins()}`);

// De knop zet de tekens uit en weer aan.
await p.locator(".proll.score .scdynbtn").click();
await settle();
ok("knop uit: geen tekens", (await marks()) === "" && (await pins()) === "", await marks());
await p.locator(".proll.score .scdynbtn").click();
await settle();
ok("knop aan: tekens terug", (await marks()) === "p f", await marks());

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
ok("na herladen dezelfde tekens", (await marks()) === "p f" && (await pins()) === "cresc", `${await marks()} | ${await pins()}`);

if (process.env.DEVLOG) {
  await p.locator(".proll.score .scbody").focus();
  await p.keyboard.press("Escape");
  await settle();
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/dynamics.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/dynamics.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
