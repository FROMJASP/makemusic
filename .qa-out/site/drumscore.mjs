// Drumnotatie (stap 9 van docs/notatie.md): een MusicXML met een drumpartij op een gitaarspoor slepen geeft een nieuw
// spoor met de drumkit; de notatie is een percussiebalk (sleutel, geen voortekening, x-koppen voor de bekkens, een
// rondje op de open hihat, de bassdrum in stem 2); klikken op de snarelijn zet een snare, pijl omhoog maakt er de
// volgende tom van; exporteren geeft weer unpitched noten met hun GM-noot. Zonder geluid.
// node .qa-out/site/drumscore.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/drumscore.jpg)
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

// Maat 1: hihat op elke tel (de vierde open), snare op 2 en 4, bassdrum een halve; maat 2: crash en bassdrum, een hele.
const inst = [[36, "Bass Drum"], [38, "Snare"], [42, "Closed Hi-Hat"], [46, "Open Hi-Hat"], [49, "Crash Cymbal"]];
const un = (step, oct, m, dur, voice, extra = "") =>
  `<note>${extra}<unpitched><display-step>${step}</display-step><display-octave>${oct}</display-octave></unpitched><duration>${dur}</duration><instrument id="P1-I${m + 1}"/><voice>${voice}</voice></note>`;
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Drums</part-name>
${inst.map(([m, n]) => `<score-instrument id="P1-I${m + 1}"><instrument-name>${n}</instrument-name></score-instrument>`).join("")}
${inst.map(([m]) => `<midi-instrument id="P1-I${m + 1}"><midi-channel>10</midi-channel><midi-unpitched>${m + 1}</midi-unpitched></midi-instrument>`).join("")}
</score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign><line>2</line></clef></attributes>
${un("G", 5, 42, 1, 1)}${un("C", 5, 38, 1, 1)}${un("G", 5, 42, 1, 1, "<chord/>")}${un("G", 5, 42, 1, 1)}${un("C", 5, 38, 1, 1)}${un("G", 5, 46, 1, 1, "<chord/>")}
<backup><duration>4</duration></backup>${un("F", 4, 36, 2, 2)}<forward><duration>2</duration></forward>
</measure><measure number="2">${un("A", 5, 49, 4, 1)}<backup><duration>4</duration></backup>${un("F", 4, 36, 4, 2)}</measure></part></score-partwise>`;
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const box = await tl.boundingBox();
const dt = await p.evaluateHandle((src) => {
  const d = new DataTransfer();
  d.items.add(new File([src], "drums.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
  return d;
}, xml);
await tl.dispatchEvent("drop", { dataTransfer: dt, clientX: box.x + 5, clientY: box.y + 10 });
await p.waitForTimeout(1200);
const lanes = await p.evaluate(() => [...document.querySelectorAll(".lane.trk[data-track]")].map((l) => ({ name: l.querySelector(".nm")?.textContent, clips: l.querySelectorAll(".clip.mc").length })));
ok("de gitaar blijft leeg, de drums op een nieuw spoor", lanes[0]?.clips === 0 && lanes[1]?.name === "Drums" && lanes[1]?.clips === 1, JSON.stringify(lanes));

const clip = await p.locator(".lane.trk[data-track]").nth(1).locator(".clip.mc").first().boundingBox();
await p.mouse.dblclick(clip.x + 20, clip.y + clip.height - 6);
await p.waitForTimeout(700);
if (!(await p.locator(".proll.score").count())) await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);
ok("de balk Drums uit het bestand", (await p.locator(".proll.score .dh button.on", { hasText: /^Drums$/ }).count()) === 1);
const glyphs = await p.evaluate(() => [...document.querySelectorAll(".proll.score text")].map((t) => t.textContent).join(""));
ok("percussiesleutel", glyphs.includes(""));
const heads = () =>
  p.evaluate(() =>
    [...document.querySelectorAll(".proll.score .head")]
      .sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x || c.getBoundingClientRect().y - a.getBoundingClientRect().y)
      .map((h) => `${h.dataset.n}${h.dataset.drum === "normal" ? "" : h.dataset.drum}${h.dataset.voice ? "v" + h.dataset.voice : ""}${h.dataset.acc}`),
  );
// Links naar rechts, op dezelfde plek van onder naar boven: bassdrum (F4, stem 2), hihat (G5 x); snare C5 met hihat; ...
const want = ["F4v2", "G5xv1", "G5xv1", "C5v1", "G5xv1", "G5xv1", "C5v1", "F4v2", "A5xv1"];
const got = await heads();
ok("koppen, plekken en stemmen", JSON.stringify(got.slice().sort()) === JSON.stringify(want.slice().sort()), JSON.stringify(got));
ok("één open hihat met een rondje", (await p.locator(".proll.score [data-open]").count()) === 1);
ok("geen voortekens (ook F4 in C niet)", got.every((h) => !/[#bn]$/.test(h)));

// Klik op de snarelijn (stap 5) op tel 3 van maat 2.
const pt = await p.evaluate(() => {
  const hs = [...document.querySelectorAll('.proll.score .head[data-n="G5"]')].map((h) => Number(h.getAttribute("x"))).sort((a, c) => a - c);
  const ppq = (hs[2] - hs[0]) / 2;
  const crash = Number(document.querySelector('.proll.score .head[data-n="A5"]').getAttribute("x"));
  const svg = document.querySelector(".proll.score .head").ownerSVGElement;
  const m = document.querySelector(".proll.score .head").getScreenCTM();
  const x = crash + 2 * ppq + 3;
  const y = 70 + (8 - 5) * 5;
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f, svg: !!svg };
});
const before = (await heads()).length;
await p.mouse.click(pt.x, pt.y);
await settle();
const after = await heads();
ok("klik op de snarelijn zet een snare (C5)", after.length === before + 1 && after.filter((h) => h.startsWith("C5")).length === 3, JSON.stringify(after));
await p.keyboard.press("ArrowUp");
await settle();
ok("pijl omhoog: de tom erboven (D5)", (await heads()).some((h) => h.startsWith("D5")), JSON.stringify(await heads()));

if (process.env.DEVLOG) {
  await p.keyboard.press("ArrowDown");
  await settle();
  await p.locator(".proll.score .scbody").focus();
  await p.keyboard.press("Escape");
  await settle();
  const sb = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/drumscore.jpg", quality: 82, clip: { x: sb.x, y: sb.y, width: Math.min(sb.width, 1100), height: sb.height } });
  console.log("beeld: public/devlog/drumscore.jpg");
}

await p.keyboard.press("Escape");
await p.locator(".ttl").first().click();
await settle();
const dl = p.waitForEvent("download");
await p.locator(".ctxmenu button", { hasText: "Export as MusicXML" }).first().click();
const out = fs.readFileSync(await (await dl).path(), "utf8");
ok("export: percussiesleutel", out.includes("<clef><sign>percussion</sign><line>2</line></clef>"));
ok("export: de snare als unpitched C5 met zijn instrument", /<unpitched><display-step>C<\/display-step><display-octave>5<\/display-octave><\/unpitched><duration>\d+<\/duration><instrument id="P\d-I39"\/>/.test(out));
ok("export: bassdrum op kanaal 10 (midi-unpitched 37)", /<midi-channel>10<\/midi-channel><midi-unpitched>37<\/midi-unpitched>/.test(out));

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
