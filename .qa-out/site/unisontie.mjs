// Unisono bij inlezen (docs/notatie.md): een .musicxml met twee gelijke E4's in een akkoord, elk met een eigen boog
// over de maatstreep (snaar 1 open, snaar 2 vijfde fret, de vervolgnoten in omgekeerde volgorde), plus een nieuwe E4.
// Het blok moet drie noten krijgen: twee van 6 tellen met elk hun snaar, en de nieuwe van 2 tellen.
// node .qa-out/site/unisontie.mjs [basis-url]
import { chromium } from "playwright";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT pagina", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const e4 = (dur, tie, str, fret, chord = false) => `<note>${chord ? "<chord/>" : ""}<pitch><step>E</step><octave>4</octave></pitch><duration>${dur}</duration>${tie ? `<tie type="${tie}"/>` : ""}<notations>${tie ? `<tied type="${tie}"/>` : ""}<technical><string>${str}</string><fret>${fret}</fret></technical></notations></note>`;
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Gtr</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
  ${e4(4, "start", 1, 0)}${e4(4, "start", 2, 5, true)}</measure>
<measure number="2">${e4(2, "", 2, 5)}${e4(2, "stop", 2, 5, true)}${e4(2, "stop", 1, 0, true)}<note><rest/><duration>2</duration></note></measure></part></score-partwise>`;
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const box = await tl.boundingBox();
const dt = await p.evaluateHandle((src) => {
  const d = new DataTransfer();
  d.items.add(new File([src], "unison.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
  return d;
}, xml);
await tl.dispatchEvent("drop", { dataTransfer: dt, clientX: box.x + 5, clientY: box.y + 10 });
await p.waitForTimeout(2500);
const notes = await p.evaluate(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open("makemusic"); q.onsuccess = () => r(q.result); });
  const all = await new Promise((r) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => r(q.result); });
  const clips = all.flatMap((x) => Object.values(x.data?.midiClips ?? {}).flat());
  return clips[0]?.notes?.map((n) => [n.pitch, n.start, n.length, n.tab ? `${n.tab.s}/${n.tab.f}` : null]).sort((a, c) => a[1] - c[1] || String(a[3]).localeCompare(String(c[3])) || c[2] - a[2]);
});
ok("drie noten: twee gebonden unisono's en een nieuwe", JSON.stringify(notes) === JSON.stringify([[64, 0, 6, "1/0"], [64, 0, 6, "2/5"], [64, 4, 2, "2/5"]]), JSON.stringify(notes));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
