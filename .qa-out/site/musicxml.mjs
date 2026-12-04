// MusicXML (stap 4 van docs/notatie.md): een .musicxml op een spoor slepen (een gitaarpart met tab en een Bb, 3/4,
// tempo 90, en een tweede part), het lege project neemt tempo en maatsoort over, de notatie toont de spelling en de
// tab uit het bestand, en "Export as MusicXML" in het titelmenu geeft een bestand met dezelfde noten terug.
// node .qa-out/site/musicxml.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/musicxml.jpg)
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

const tuning = ["E2", "A2", "D3", "G3", "B3", "E4"].map((n, i) => `<staff-tuning line="${i + 1}"><tuning-step>${n[0]}</tuning-step><tuning-octave>${n[1]}</tuning-octave></staff-tuning>`).join("");
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>Drop test</work-title></work>
<part-list><score-part id="P1"><part-name>Gtr</part-name></score-part><score-part id="P2"><part-name>Flute</part-name></score-part></part-list>
<part id="P1"><measure number="1">
  <attributes><divisions>1</divisions><key><fifths>-1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time>
  <clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef><staff-details>${tuning}</staff-details></attributes>
  <direction><sound tempo="90"/></direction>
  <note><pitch><step>B</step><alter>-1</alter><octave>3</octave></pitch><duration>1</duration><notations><technical><string>3</string><fret>3</fret></technical></notations></note>
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><notations><technical><string>2</string><fret>1</fret></technical></notations></note>
  <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><notations><technical><string>2</string><fret>3</fret></technical></notations></note>
</measure></part>
<part id="P2"><measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>F</step><octave>5</octave></pitch><duration>3</duration></note>
</measure></part></score-partwise>`;
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const box = await tl.boundingBox();
const dt = await p.evaluateHandle((src) => {
  const d = new DataTransfer();
  d.items.add(new File([src], "drop.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
  return d;
}, xml);
await tl.dispatchEvent("drop", { dataTransfer: dt, clientX: box.x + 5, clientY: box.y + 10 });
await p.waitForTimeout(1200);
const lanes = await p.evaluate(() => [...document.querySelectorAll(".lane.trk[data-track]")].map((l) => ({ name: l.querySelector(".nm")?.textContent, clips: l.querySelectorAll(".clip.mc").length })));
ok("eerste part op dit spoor, de tweede op een nieuw spoor", lanes[0]?.clips === 1 && lanes[1]?.name === "Flute" && lanes[1]?.clips === 1, JSON.stringify(lanes));
const tempo = await p.evaluate(() => document.querySelector(".tempobox")?.textContent ?? "");
ok("leeg project: tempo 90 uit het bestand", /90/.test(tempo), tempo);

// Openen in de notatie: Bb staat als Bb (niet A#), de tab uit het bestand.
const clip = await p.locator(".lane.trk[data-track]").first().locator(".clip.mc").first().boundingBox();
await p.mouse.dblclick(clip.x + 20, clip.y + clip.height - 6);
await p.waitForTimeout(700);
if (!(await p.locator(".proll.score").count())) await p.locator(".proll .dh button", { hasText: "Score" }).click();
await settle();
await p.evaluate(() => document.fonts.ready);
const heads = await p.evaluate(() => [...document.querySelectorAll(".proll.score .head")].sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x).map((h) => h.dataset.n));
ok("spelling Bb3 C4 D4", JSON.stringify(heads) === '["Bb3","C4","D4"]', JSON.stringify(heads));
const tabs = await p.evaluate(() => [...document.querySelectorAll(".proll.score .tabn")].sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x).map((t) => t.dataset.tab));
ok("tab uit het bestand: 3/3 2/1 2/3", JSON.stringify(tabs) === '["3/3","2/1","2/3"]', JSON.stringify(tabs));
ok("maatsoort 3/4 uit het bestand", (await p.evaluate(() => [...document.querySelectorAll(".proll.score text")].map((t) => t.textContent).join(""))).includes(""));

if (process.env.DEVLOG) {
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/musicxml.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/musicxml.jpg");
}

// Exporteren via het titelmenu.
await p.keyboard.press("Escape");
await p.locator(".ttl").first().click();
await settle();
const dl = p.waitForEvent("download");
await p.locator(".ctxmenu button", { hasText: "Export as MusicXML" }).first().click();
const file = await dl;
const out = fs.readFileSync(await file.path(), "utf8");
ok("bestandsnaam .musicxml", file.suggestedFilename().endsWith(".musicxml"), file.suggestedFilename());
ok("twee parts: het bestaande spoor en Flute", out.includes("<part-name>Guitar</part-name>") && out.includes("<part-name>Flute</part-name>"));
ok("Bb3 met snaar 3 fret 3", /<step>B<\/step><alter>-1<\/alter><octave>3<\/octave>[\s\S]*?<string>3<\/string><fret>3<\/fret>/.test(out));
ok("3/4, een mol, tempo 90", out.includes("<beats>3</beats><beat-type>4</beat-type>") && out.includes("<fifths>-1</fifths>") && out.includes('<sound tempo="90"/>'));
ok("F5 als gepunteerde halve", /<step>F<\/step><octave>5<\/octave><\/pitch><duration>144<\/duration>[\s\S]*?<type>half<\/type><dot\/>/.test(out));
fs.writeFileSync(".qa-out/site/musicxml-export.musicxml", out);

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
