// Afdrukken en PDF (stap 8 van docs/notatie.md): titelmenu "Print score…" zet de notatie klaar en roept de
// printfunctie aan; op papier eerst de partituur (beide partijen per systeem, accolade, namen links), dan elke partij
// op een nieuwe pagina met titel en naam, per regel zoveel maten als passen, en onderaan elke pagina een nummer.
// De systemen zijn vooraf met de hand uitgerekend (zie verify-pages.ts): partij 1 met achtsten (44 per kwartnoot,
// regel 951) 0-4 4-8 8-12 12-16, partij 2 met hele noten (36) 0-5 5-10 10-15 15-16.
// Partituur, 44 per kwartnoot (de kortste noot van allebei): eerste regel 971 - 100 (namen) - 20 = 851 breed, maat 0
// 90 + 176 = 266, elke volgende 30 + 176 = 206: 266 + 2 x 206 = 678, een derde past niet: 0-3. Daarna 971 - 70 - 20 =
// 881, eerste maat 64 + 176 = 240, plus drie keer 206 = 858: 3-7 7-11 11-15 15-16.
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
const info = await p.evaluate(() => {
  const sec = (id) => [...document.querySelectorAll(`.scoreprint .scpage[data-section="${id}"]`)];
  const ids = [...new Set([...document.querySelectorAll(".scoreprint .scpage")].map((x) => x.dataset.section))];
  return {
    title: document.querySelector(".scoreprint .sctitle")?.textContent,
    sections: ids,
    full: sec("score").flatMap((pg) => [...pg.querySelectorAll(".scfull")]).map((f) => ({
      sys: `${f.dataset.from}-${f.dataset.to}`,
      names: [...f.querySelectorAll(".scfullname")].map((n) => n.textContent),
      staves: f.querySelectorAll(".scsys").length,
      brace: !!f.querySelector(".scbrace .scbracket"),
      width: Math.round(f.getBoundingClientRect ? Number(f.querySelector(".scfullpart").style.paddingLeft.replace("px", "")) + Number(f.querySelector(".scsys").getAttribute("width")) : 0),
    })),
    parts: ids.filter((x) => x !== "score").map((id) => ({
      name: sec(id)[0]?.querySelector(".scpartname")?.textContent,
      sys: sec(id).flatMap((pg) => [...pg.querySelectorAll(".scsys")]).map((v) => `${v.dataset.from}-${v.dataset.to}`).join(" "),
      widths: sec(id).flatMap((pg) => [...pg.querySelectorAll(".scsys")]).map((v) => Number(v.getAttribute("width"))),
    })),
    numbers: [...document.querySelectorAll(".scoreprint .scpage .scpageno")].map((n) => n.textContent),
  };
});
const lanes = await p.evaluate(() => [...document.querySelectorAll(".lane.trk[data-track] .nm")].map((n) => n.textContent));
ok("titel van het project bovenaan", info.title === title, `${info.title} / ${title}`);
ok("eerst de partituur, dan twee partijen", info.sections.length === 3 && info.sections[0] === "score", JSON.stringify(info.sections));
ok("partituur: 0-3 3-7 7-11 11-15 15-16", info.full.map((f) => f.sys).join(" ") === "0-3 3-7 7-11 11-15 15-16", info.full.map((f) => f.sys).join(" "));
ok("partituur: elk systeem twee balken en een accolade", info.full.every((f) => f.staves === 2 && f.brace));
ok("partituur: hele namen op het eerste systeem, daarna kort", JSON.stringify(info.full[0]?.names) === JSON.stringify(lanes) && info.full.slice(1).every((f) => JSON.stringify(f.names) === JSON.stringify(lanes.map((n) => (n.length <= 5 ? n : n.slice(0, 3).trimEnd() + ".")))), JSON.stringify(info.full.map((f) => f.names)));
// Namen plus notatie zo breed als de regel: 100 x 0,7 + 871 x 0,7 = 679,7, daarna 49 + 630,7.
ok("partituur zo breed als de regel", info.full.slice(0, 4).every((f) => Math.abs(f.width - 680) <= 1), JSON.stringify(info.full.map((f) => f.width)));
ok("twee partijen met de namen van de sporen", info.parts.length === 2 && info.parts[0].name === lanes[0] && info.parts[1].name === lanes[1], JSON.stringify(info.parts.map((x) => x.name)) + JSON.stringify(lanes));
ok("partij 1: vier systemen van vier maten", info.parts[0]?.sys === "0-4 4-8 8-12 12-16", info.parts[0]?.sys);
ok("partij 2: vijf, vijf, vijf, één", info.parts[1]?.sys === "0-5 5-10 10-15 15-16", info.parts[1]?.sys);
// Uitgevuld tot de regel: 971 eenheden maal 0,7 is 679,7 px; het laatste systeem van partij 2 is korter.
const full = 971 * 0.7;
ok("volle systemen zo breed als de regel", [...info.parts[0].widths, ...info.parts[1].widths.slice(0, 3)].every((w) => Math.abs(w - full) < 1), JSON.stringify(info.parts.map((x) => x.widths.map(Math.round))));
ok("laatste systeem van partij 2 niet uitgevuld", info.parts[1].widths[3] < full * 0.5, String(info.parts[1].widths[3]));
// Hoogte van een balk op papier: van 4,5 ruimte boven de bovenste lijn (y 25) tot 2 ruimtes onder step -6 (y 70 + 14 x 5
// + 20 = 160): 135 x 0,7 = 94,5 px. Een systeem van de partituur: 2 x 94,5 + 6 tussen de partijen + 10 eronder = 205.
// Pagina 970 (1000 min 30 voor het nummer): titel 54 + 4 x 205 = 874, de vijfde (1079) gaat naar pagina 2.
// Een partij: 54 + 26 + 4 x 104,5 = 498, één pagina. Nummers per deel, de partijen met hun naam.
ok("paginanummers", JSON.stringify(info.numbers) === JSON.stringify(["1", "2", `${lanes[0]} · 1`, `${lanes[1]} · 1`]), JSON.stringify(info.numbers));

// Op papier: alleen de notatie, vier pagina's (twee voor de partituur, elke partij een eigen pagina).
await p.emulateMedia({ media: "print" });
ok("op papier alleen de notatie", await p.evaluate(() => getComputedStyle(document.querySelector(".scoreprint")).display === "block" && [...document.body.children].filter((c) => !c.classList.contains("scoreprint") && c.tagName !== "SCRIPT").every((c) => getComputedStyle(c).display === "none")));
const pdf = await p.pdf({ format: "A4", preferCSSPageSize: true });
const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
ok("vier pagina's A4", pages === 4, String(pages));

if (process.env.DEVLOG) {
  await p.setViewportSize({ width: 794, height: 1123 });
  await p.addStyleTag({ content: ".scoreprint{padding:57px;background:#fff;width:794px;box-sizing:border-box}" });
  await p.waitForTimeout(300);
  await p.locator(".scoreprint .scpage").first().screenshot({ path: "public/devlog/print.jpg", quality: 85 });
  console.log("beeld: public/devlog/print.jpg");
}

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles klopt");
process.exit(fails ? 1 : 0);
