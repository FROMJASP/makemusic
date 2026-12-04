// Voorteken per noot (notatielijst 3 stap 4): een MusicXML met F#4 F#4 G4 A4 in C slepen. Eerst alleen een kruis op de
// eerste F#. Via het notenmenu (Accidental): de tweede F# toont zijn kruis (Show), de G een herstellingsteken tussen
// haakjes, het kruis van de eerste F# verdwijnt (Hide), en Auto zet alles terug. Zonder geluid.
// node .qa-out/site/accshow.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/accshow.jpg)
import { chromium } from "playwright";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const settle = () => p.waitForTimeout(450);

const nt = (step, alter, acc = "") =>
  `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${acc}</note>`;
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Keys</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
${nt("F", 1, "<accidental>sharp</accidental>")}${nt("F", 1)}${nt("G", 0)}${nt("A", 0)}
</measure></part></score-partwise>`;
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const box = await tl.boundingBox();
const dt = await p.evaluateHandle((src) => {
  const d = new DataTransfer();
  d.items.add(new File([src], "acc.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
  return d;
}, xml);
await tl.dispatchEvent("drop", { dataTransfer: dt, clientX: box.x + 5, clientY: box.y + 10 });
await p.waitForTimeout(1200);
const clip = await p.locator(".clip.mc").first().boundingBox();
await p.mouse.dblclick(clip.x + 20, clip.y + clip.height - 6);
await p.waitForTimeout(700);
if (!(await p.locator(".proll.score").count())) await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);

// Per kop van links naar rechts: het teken ervoor ("-" geen, "()" tussen haakjes).
const accs = () =>
  p.evaluate(() => {
    const hs = [...document.querySelectorAll(".proll.score .head")].map((h) => h.getBoundingClientRect()).sort((a, c) => a.x - c.x);
    const as = [...document.querySelectorAll(".proll.score [data-acc]")].map((a) => ({ r: a.getBoundingClientRect(), t: a.dataset.acc + (a.dataset.caut ? "()" : "") }));
    return hs.map((h) => as.find((a) => a.r.right <= h.left + 2 && h.left - a.r.right < 30)?.t ?? "-");
  });
ok("eerst alleen het kruis van de eerste F#", JSON.stringify(await accs()) === '["#","-","-","-"]', JSON.stringify(await accs()));

const headAt = async (i, opts = {}) => {
  const pt = await p.evaluate((i) => {
    const h = [...document.querySelectorAll(".proll.score .head")].sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x)[i];
    const m = h.getScreenCTM();
    const x = Number(h.getAttribute("x")) + 5;
    const y = Number(h.getAttribute("y"));
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
  }, i);
  await p.mouse.click(pt.x, pt.y, opts);
  await settle();
};
const pick = async (i, label) => {
  await headAt(i);
  await headAt(i, { button: "right" });
  await p.locator(".ctxmenu .choice", { hasText: "Accidental" }).locator("button", { hasText: new RegExp(`^${label.replace(/[()]/g, "\\$&")}$`) }).click();
  await settle();
};
await pick(1, "Show");
await pick(2, "( )");
ok("Show en haakjes", JSON.stringify(await accs()) === '["#","#","n()","-"]', JSON.stringify(await accs()));
await pick(0, "Hide");
ok("Hide haalt het kruis weg, de tweede F# houdt het zijne", JSON.stringify(await accs()) === '["-","#","n()","-"]', JSON.stringify(await accs()));
// Bewaard in het project: herladen toont hetzelfde.
await p.waitForTimeout(1200);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
if (!(await p.locator(".proll.score").count())) {
  const c2 = await p.locator(".clip.mc").first().boundingBox();
  await p.mouse.dblclick(c2.x + 20, c2.y + c2.height - 6);
  await p.waitForTimeout(700);
  if (!(await p.locator(".proll.score").count())) await p.locator(".proll .dh button", { hasText: "Score" }).click();
  await settle();
}
await p.evaluate(() => document.fonts.ready);
ok("na herladen hetzelfde", JSON.stringify(await accs()) === '["-","#","n()","-"]', JSON.stringify(await accs()));

if (process.env.DEVLOG) {
  await p.keyboard.press("Escape");
  await settle();
  const bx = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/accshow.jpg", quality: 82, clip: { x: bx.x, y: bx.y, width: Math.min(bx.width, 760), height: Math.min(bx.height, 260) } });
  console.log("beeld: public/devlog/accshow.jpg");
}
for (const i of [0, 1, 2]) await pick(i, "Auto");
ok("Auto zet alles terug", JSON.stringify(await accs()) === '["#","-","-","-"]', JSON.stringify(await accs()));

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
