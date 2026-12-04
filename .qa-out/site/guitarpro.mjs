// Guitar Pro (stap 4 van docs/notatie.md): een gitaarpartij met tab als MusicXML erin slepen, "Export as Guitar Pro"
// in het titelmenu geeft een .gp (GP7, een zip), en die .gp in een nieuw project slepen geeft dezelfde noten, tab,
// stemming en tempo terug. Zonder geluid.
// node .qa-out/site/guitarpro.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/guitarpro.jpg)
import { chromium } from "playwright";
import fs from "node:fs";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
let p;
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
const settle = () => p.waitForTimeout(450);
// Elk project in een eigen, lege browsercontext (Projects opent dan meteen New project).
const fresh = async () => {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
  await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: /create/i }).first().click();
  await p.waitForURL(/studio\/(local|file)/);
  await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await p.waitForTimeout(1500);
};
const drop = async (name, bytes, type) => {
  const tl = p.locator(".lane.trk[data-track] > .tl").first();
  const box = await tl.boundingBox();
  const dt = await p.evaluateHandle(([n, arr, t]) => {
    const d = new DataTransfer();
    d.items.add(new File([new Uint8Array(arr)], n, { type: t }));
    return d;
  }, [name, [...bytes], type]);
  await tl.dispatchEvent("drop", { dataTransfer: dt, clientX: box.x + 5, clientY: box.y + 10 });
  await p.waitForTimeout(1500);
};
const openScore = async () => {
  const clip = await p.locator(".lane.trk[data-track]").first().locator(".clip.mc").first().boundingBox();
  await p.mouse.dblclick(clip.x + 20, clip.y + clip.height - 6);
  await p.waitForTimeout(700);
  if (!(await p.locator(".proll.score").count())) await p.locator(".proll .dh button", { hasText: "Score" }).click();
  await settle();
  return p.evaluate(() => ({
    heads: [...document.querySelectorAll(".proll.score .head")].sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x).map((h) => h.dataset.n),
    tabs: [...document.querySelectorAll(".proll.score .tabn")].sort((a, c) => a.getBoundingClientRect().x - c.getBoundingClientRect().x).map((t) => t.dataset.tab),
    tempo: document.querySelector(".tempobox")?.textContent ?? "",
  }));
};

// Drop D, tempo 100: D2 open op de lage snaar, A2 op snaar 5 open, D3 op snaar 4 open, F3 op snaar 4 fret 3.
const tuning = ["D2", "A2", "D3", "G3", "B3", "E4"].map((n, i) => `<staff-tuning line="${i + 1}"><tuning-step>${n[0]}</tuning-step><tuning-octave>${n[1]}</tuning-octave></staff-tuning>`).join("");
const tech = (s, f) => `<notations><technical><string>${s}</string><fret>${f}</fret></technical></notations>`;
const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Riff</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef><staff-details><staff-lines>6</staff-lines>${tuning}</staff-details></attributes>
<direction><sound tempo="100"/></direction>
<note><pitch><step>D</step><octave>2</octave></pitch><duration>1</duration>${tech(6, 0)}</note>
<note><pitch><step>A</step><octave>2</octave></pitch><duration>1</duration>${tech(5, 0)}</note>
<note><pitch><step>D</step><octave>3</octave></pitch><duration>1</duration>${tech(4, 0)}</note>
<note><pitch><step>F</step><octave>3</octave></pitch><duration>1</duration>${tech(4, 3)}</note>
</measure></part></score-partwise>`;
await fresh();
await drop("riff.musicxml", Buffer.from(xml), "application/xml");
let st = await openScore();
ok("MusicXML erin: D2 A2 D3 F3 met tab", JSON.stringify(st.heads) === '["D2","A2","D3","F3"]' && JSON.stringify(st.tabs) === '["6/0","5/0","4/0","4/3"]', JSON.stringify(st));

await p.keyboard.press("Escape");
await p.locator(".ttl").first().click();
await settle();
const dl = p.waitForEvent("download");
await p.locator(".ctxmenu button", { hasText: "Export as Guitar Pro" }).first().click();
const file = await dl;
const gp = fs.readFileSync(await file.path());
ok("een .gp (zip)", file.suggestedFilename().endsWith(".gp") && gp[0] === 0x50 && gp[1] === 0x4b, `${file.suggestedFilename()} ${gp.length} bytes`);
fs.writeFileSync(".qa-out/site/guitarpro-export.gp", gp);

// De .gp in een nieuw project: dezelfde noten, tab, drop D en tempo 100.
await fresh();
await drop("riff.gp", gp, "application/octet-stream");
st = await openScore();
ok(".gp erin: dezelfde noten en tab", JSON.stringify(st.tabs) === '["6/0","5/0","4/0","4/3"]' && st.heads.length === 4, JSON.stringify(st));
ok(".gp erin: tempo 100", /100/.test(st.tempo), st.tempo);
if (process.env.DEVLOG) {
  const box = await p.locator(".proll.score").boundingBox();
  await p.screenshot({ path: "public/devlog/guitarpro.jpg", quality: 82, clip: { x: box.x, y: box.y, width: Math.min(box.width, 1100), height: box.height } });
  console.log("beeld: public/devlog/guitarpro.jpg");
}
await p.locator(".proll.score .dh button", { hasText: /^Tab$/ }).click();
await settle();
ok(".gp erin: stemming Drop D", (await p.locator(".ctxmenu button.checked, .ctxmenu [aria-checked=true]", { hasText: "Drop D" }).count()) >= 1, (await p.locator(".ctxmenu").innerText()).replace(/\n/g, " | "));

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
