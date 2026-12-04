// Liedtekst in de notatie (stap 7 van docs/notatie.md): L typt lettergrepen (spatie volgende noot, "-" het woord loopt
// door, Enter klaar), dubbelklik bewerkt, "Lyrics from" haalt de tekst uit het Notes-paneel, en alles blijft na herladen.
// Zonder geluid.
// node .qa-out/site/lyrics.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/lyrics.jpg)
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
// G4 G4 A4 G4 in kwarten, en E4 onder de A4 (een akkoord: de tekst hoort bij de bovenste noot).
for (const [k, pitch] of [67, 67, 69, 67].entries()) await put(k, pitch, 1);
await put(2, 64, 1);
await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);

const lyrics = () => p.evaluate(() => [...document.querySelectorAll(".proll.score .sclyr")]
  .sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x).map((d) => d.textContent).join(" "));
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

// L op de eerste noot en typen: Hap - py spatie birth - day Enter.
await clickHead("G4");
await p.keyboard.press("l");
await settle();
ok("L opent het invoerveld", (await p.locator(".proll.score .sclyrin").count()) === 1);
for (const k of ["H", "a", "p", "-", "p", "y", " ", "b", "i", "r", "t", "h", "-", "d", "a", "y", "Enter"]) await p.keyboard.press(k === " " ? "Space" : k);
await settle();
ok("vier lettergrepen met streepjes ertussen", (await lyrics()) === "Hap - py birth - day", await lyrics());
ok("veld dicht na Enter", (await p.locator(".proll.score .sclyrin").count()) === 0);
const onA4 = await p.evaluate(() => {
  const ly = [...document.querySelectorAll(".proll.score .sclyr:not(.hy)")].find((t) => t.textContent === "birth");
  const a4 = document.querySelector('.proll.score .head[data-n="A4"]');
  return ly && a4 ? Math.abs(ly.getBoundingClientRect().x + ly.getBoundingClientRect().width / 2 - (a4.getBoundingClientRect().x + a4.getBoundingClientRect().width / 2)) : 99;
});
ok("birth staat onder het akkoord", onA4 < 6, `${onA4.toFixed(1)} px`);

// Dubbelklik op "py" en vervangen door "pie".
await p.locator(".proll.score .sclyr", { hasText: /^py$/ }).dblclick();
await settle();
ok("dubbelklik: het veld met de lettergreep", (await p.locator(".proll.score .sclyrin").inputValue()) === "py");
await p.keyboard.type("pie");
await p.keyboard.press("Enter");
await settle();
ok("bewerkt", (await lyrics()) === "Hap - pie birth - day", await lyrics());

// Uit het Notes-paneel: "La la li-lo" vanaf de eerste noot.
await p.locator("button.m:has-text('View')").click();
await p.locator(".viewdrop button", { hasText: /^Notes/ }).click();
await p.locator(".notedoc").waitFor({ timeout: 8000 });
await p.locator(".notedoc").click();
await p.keyboard.type("La la li-lo");
await p.waitForTimeout(1500);
await clickHead("G4", { button: "right" });
await p.locator(".ctxmenu .choice", { hasText: "Lyrics from" }).locator("button", { hasText: /^Lyrics$/ }).click();
await settle();
ok("Lyrics from Notes", (await lyrics()) === "La la li - lo", await lyrics());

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
ok("na herladen dezelfde tekst", (await lyrics()) === "La la li - lo", await lyrics());

if (process.env.DEVLOG) {
  // Een tweede maat erbij: "Hap-py birth-day to you".
  await clickHead("G4");
  await p.keyboard.press("l");
  await settle();
  for (const w of ["Hap-", "py ", "birth-", "day"]) await p.keyboard.type(w);
  await p.keyboard.press("Enter");
  await settle();
  await p.locator(".proll.score .scbody").focus();
  await p.keyboard.press("Escape");
  await settle();
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/lyrics.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/lyrics.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
