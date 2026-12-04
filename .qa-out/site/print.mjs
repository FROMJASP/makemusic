// Afdrukken en PDF (stap 8 van docs/notatie.md): titelmenu "Print score…" zet de notatie van alle partijen klaar en
// roept de printfunctie aan; op papier staat de titel, elke partij op een nieuwe pagina met zijn naam, en per regel
// zoveel maten als passen. De systemen zijn vooraf met de hand uitgerekend (zie verify-pages.ts): partij 1 met achtsten
// (44 per kwartnoot, regel 951) 0-4 4-8 8-12 12-16, partij 2 met hele noten (36) 0-5 5-10 10-15 15-16.
// node .qa-out/site/print.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/print.jpg)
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

const steps = ["C", "D", "E", "F", "G", "A", "B", "C"];
const bar1 = (i) => steps.map((s, k) => `<note><pitch><step>${s}</step><octave>${k === 7 ? 5 : 4}</octave></pitch><duration>1</duration><type>eighth</type></note>`).join("");
const bar2 = () => `<note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><type>whole</type></note>`;
const part = (id, clef, fn) => `<part id="${id}">${Array.from({ length: 16 }, (_, i) =>
  `<measure number="${i + 1}">${i === 0 ? `<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef>${clef}</clef></attributes>` : ""}${fn(i)}</measure>`).join("")}</part>`;
const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">
<part-list><score-part id="P1"><part-name>Melody</part-name></score-part><score-part id="P2"><part-name>Bass</part-name></score-part></part-list>
${part("P1", "<sign>G</sign><line>2</line>", bar1)}${part("P2", "<sign>F</sign><line>4</line>", bar2)}</score-partwise>`;
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const box = await tl.boundingBox();
const dt = await p.evaluateHandle((src) => {
  const d = new DataTransfer();
  d.items.add(new File([src], "print.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
  return d;
}, xml);
await tl.dispatchEvent("drop", { dataTransfer: dt, clientX: box.x + 5, clientY: box.y + 10 });
await p.waitForTimeout(1200);

// De printfunctie van de browser vervangen door een teller (geen venster in een headless test).
await p.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
const title = (await p.locator(".ttl").first().textContent()).trim();
await p.locator(".ttl").first().click();
await p.waitForTimeout(300);
await p.locator(".ctxmenu button", { hasText: "Print score" }).first().click();
await p.waitForTimeout(1500);
ok("printfunctie aangeroepen", (await p.evaluate(() => window.__printed)) === 1);
const info = await p.evaluate(() => ({
  title: document.querySelector(".scoreprint .sctitle")?.textContent,
  parts: [...document.querySelectorAll(".scoreprint .scpart")].map((s) => ({
    name: s.querySelector(".scpartname")?.textContent,
    sys: [...s.querySelectorAll(".scsys")].map((v) => `${v.dataset.from}-${v.dataset.to}`).join(" "),
    widths: [...s.querySelectorAll(".scsys")].map((v) => Number(v.getAttribute("width"))),
  })),
}));
const lanes = await p.evaluate(() => [...document.querySelectorAll(".lane.trk[data-track] .nm")].map((n) => n.textContent));
ok("titel van het project bovenaan", info.title === title, `${info.title} / ${title}`);
ok("twee partijen met de namen van de sporen", info.parts.length === 2 && info.parts[0].name === lanes[0] && info.parts[1].name === lanes[1], JSON.stringify(info.parts.map((x) => x.name)) + JSON.stringify(lanes));
ok("partij 1: vier systemen van vier maten", info.parts[0]?.sys === "0-4 4-8 8-12 12-16", info.parts[0]?.sys);
ok("partij 2: vijf, vijf, vijf, één", info.parts[1]?.sys === "0-5 5-10 10-15 15-16", info.parts[1]?.sys);
// Uitgevuld tot de regel: 971 eenheden maal 0,7 is 679,7 px; het laatste systeem van partij 2 is korter.
const full = 971 * 0.7;
ok("volle systemen zo breed als de regel", [...info.parts[0].widths, ...info.parts[1].widths.slice(0, 3)].every((w) => Math.abs(w - full) < 1), JSON.stringify(info.parts.map((x) => x.widths.map(Math.round))));
ok("laatste systeem van partij 2 niet uitgevuld", info.parts[1].widths[3] < full * 0.5, String(info.parts[1].widths[3]));

// Op papier: alleen de notatie, twee pagina's (elke partij een eigen pagina).
await p.emulateMedia({ media: "print" });
ok("op papier alleen de notatie", await p.evaluate(() => getComputedStyle(document.querySelector(".scoreprint")).display === "block" && [...document.body.children].filter((c) => !c.classList.contains("scoreprint") && c.tagName !== "SCRIPT").every((c) => getComputedStyle(c).display === "none")));
const pdf = await p.pdf({ format: "A4", preferCSSPageSize: true });
const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
ok("twee pagina's A4", pages === 2, String(pages));

if (process.env.DEVLOG) {
  await p.setViewportSize({ width: 794, height: 1123 });
  await p.addStyleTag({ content: ".scoreprint{padding:57px;background:#fff;width:794px;box-sizing:border-box}" });
  await p.waitForTimeout(300);
  await p.locator(".scoreprint .scpart").first().screenshot({ path: "public/devlog/print.jpg", quality: 85 });
  console.log("beeld: public/devlog/print.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
