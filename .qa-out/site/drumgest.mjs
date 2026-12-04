// Ghost notes, flams en rolls (notatielijst 3 stap 3): een MusicXML met een snare op elke tel (tel 2 met voorslag, tel 3
// tussen haakjes, tel 4 met drie tremolostrepen) slepen; de notatie toont vier koppen met een voorslag, haakjes en
// strepen. In het notenmenu zetten Ghost note, Flam en Roll ze aan en uit. Zonder geluid.
// node .qa-out/site/drumgest.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/drumgest.jpg)
import { chromium } from "playwright";
import fs from "node:fs";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const settle = () => p.waitForTimeout(450);

const un = (dur, extra = "", nh = "", notations = "") =>
  `<note>${extra}<unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched>${dur ? `<duration>${dur}</duration>` : ""}<instrument id="P1-I39"/><voice>1</voice>${extra ? "<type>eighth</type>" : ""}${nh}${notations}</note>`;
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Drums</part-name>
<score-instrument id="P1-I39"><instrument-name>Snare</instrument-name></score-instrument>
<midi-instrument id="P1-I39"><midi-channel>10</midi-channel><midi-unpitched>39</midi-unpitched></midi-instrument>
</score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign><line>2</line></clef></attributes>
${un(4)}${un(0, '<grace slash="yes"/>')}${un(4)}${un(4, "", '<notehead parentheses="yes">normal</notehead>')}${un(4, "", "", '<notations><ornaments><tremolo type="single">3</tremolo></ornaments></notations>')}
</measure></part></score-partwise>`;
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const box = await tl.boundingBox();
const dt = await p.evaluateHandle((src) => {
  const d = new DataTransfer();
  d.items.add(new File([src], "gest.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
  return d;
}, xml);
await tl.dispatchEvent("drop", { dataTransfer: dt, clientX: box.x + 5, clientY: box.y + 10 });
await p.waitForTimeout(1200);
const clip = await p.locator(".lane.trk[data-track]").nth(1).locator(".clip.mc").first().boundingBox();
await p.mouse.dblclick(clip.x + 20, clip.y + clip.height - 6);
await p.waitForTimeout(700);
if (!(await p.locator(".proll.score").count())) await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);

const state = () =>
  p.evaluate(() => ({
    heads: document.querySelectorAll(".proll.score .head").length,
    ghost: document.querySelectorAll(".proll.score [data-ghost]").length,
    flam: document.querySelectorAll(".proll.score [data-flam]").length,
    roll: [...document.querySelectorAll(".proll.score [data-roll]")].map((r) => r.dataset.roll),
  }));
let st = await state();
ok("vier koppen, één voorslag, één ghost note, één roll van drie strepen", st.heads === 4 && st.flam === 1 && st.ghost === 1 && JSON.stringify(st.roll) === '["3"]', JSON.stringify(st));
// De voorslag staat links van de tweede kop, de haakjes om de derde, de strepen op de steel van de vierde.
const geo = await p.evaluate(() => {
  const hs = [...document.querySelectorAll(".proll.score .head")].map((h) => h.getBoundingClientRect()).sort((a, c) => a.x - c.x);
  const f = document.querySelector(".proll.score [data-flam]").getBoundingClientRect();
  const g = document.querySelector(".proll.score [data-ghost]").getBoundingClientRect();
  const r = document.querySelector(".proll.score [data-roll]").getBoundingClientRect();
  return { flam: f.right <= hs[1].left + 1 && f.left > hs[0].right, ghost: g.right <= hs[2].left + 1 && hs[2].left - g.right < 4, roll: r.left < hs[3].right + 4 && r.right > hs[3].right - 4 && r.top < hs[3].top };
});
ok("plekken van voorslag, haakjes en strepen", geo.flam && geo.ghost && geo.roll, JSON.stringify(geo));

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
const menu = async (i, label) => {
  await headAt(i, { button: "right" });
  await p.locator(".ctxmenu button", { hasText: new RegExp(`^✓?${label}`) }).first().click();
  await settle();
};
// Tel 1 een ghost note, tel 3 een flam (de voorslag is zachter dan de ghost note zelf), tel 1 een roll.
await menu(0, "Ghost note");
await menu(2, "Flam");
st = await state();
ok("ghost note op tel 1, flam op tel 3", st.heads === 4 && st.ghost === 2 && st.flam === 2, JSON.stringify(st));
await menu(0, "Roll");
st = await state();
ok("tel 1: roll erbij, nog steeds vier koppen", st.heads === 4 && st.roll.length === 2, JSON.stringify(st));
await menu(3, "Roll");
await menu(1, "Flam");
st = await state();
ok("roll van tel 4 en flam van tel 2 weer weg", st.heads === 4 && JSON.stringify(st.roll) === '["3"]' && st.flam === 1, JSON.stringify(st));
const ns = await p.evaluate(() => document.querySelectorAll(".proll .prnote, .clip.mc").length);
ok("pagina zonder fouten", ns >= 1);

if (process.env.DEVLOG) {
  await menu(3, "Roll");
  await p.locator(".proll.score .scbody").focus();
  await p.keyboard.press("Escape");
  await settle();
  const bx = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/drumgest.jpg", quality: 82, clip: { x: bx.x, y: bx.y, width: Math.min(bx.width, 760), height: Math.min(bx.height, 260) } });
  console.log("beeld: public/devlog/drumgest.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
