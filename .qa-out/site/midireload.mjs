// MIDI-blokken in een lokaal project na herladen (bugjacht 4-12-2026, melding van de piano-roll-chat):
// blok met noten maken, herladen, en kijken of blok en noten er nog zijn, op het scherm en in IndexedDB.
// `node .qa-out/site/midireload.mjs [basis]`
import { chromium } from "playwright";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--mute-audio"] });
const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FOUT", m); };
p.on("pageerror", (e) => console.log("paginafout", e.message));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const url = p.url();
const id = new URL(url).searchParams.get("id") ?? url.split("/").pop();
const stored = () => p.evaluate(async (id) => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic", 2); r.onsuccess = () => res(r.result); });
  const pr = await new Promise((res) => { const t = db.transaction("projects").objectStore("projects").get(id); t.onsuccess = () => res(t.result); });
  const mc = pr?.data?.midiClips ?? {};
  return Object.values(mc).flat().map((c) => ({ id: c.id, notes: (c.notes ?? []).length, start: c.start, bars: c.bars }));
}, id);
// Blok maken: dubbelklik op de baan.
const tl = p.locator(".lane.trk[data-track]:not(.special) > .tl").first();
const bb = await tl.boundingBox();
await p.mouse.dblclick(bb.x + 30, bb.y + bb.height / 2);
await p.waitForTimeout(1200);
// Noten erin zoals een opgeslagen project ze heeft: van de pagina weg, IndexedDB bijwerken, terug.
await p.waitForTimeout(1500);
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(async (id) => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic", 2); r.onsuccess = () => res(r.result); });
  const pr = await new Promise((res) => { const t = db.transaction("projects").objectStore("projects").get(id); t.onsuccess = () => res(t.result); });
  for (const list of Object.values(pr.data.midiClips ?? {})) for (const c of list) c.notes = [
    { pitch: 60, start: 0, length: 1, vel: 100 }, { pitch: 64, start: 1, length: 1, vel: 100 }, { pitch: 67, start: 2, length: 1, vel: 100 },
  ];
  await new Promise((res) => { const t = db.transaction("projects", "readwrite"); t.objectStore("projects").put(pr, id); t.oncomplete = res; });
}, id);
await p.goto(url, { waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2500);
const before = await stored();
console.log("voor herladen in IndexedDB", JSON.stringify(before));
const dom = () => p.evaluate(() => [...document.querySelectorAll(".clip.mc")].map((e) => "noten:" + e.querySelectorAll("svg.notes > *").length));
console.log("voor herladen op scherm", JSON.stringify(await dom()));
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(3000);
const after = await stored();
console.log("na herladen in IndexedDB", JSON.stringify(after));
const shown = await dom();
console.log("na herladen op scherm", JSON.stringify(shown));
ok(before.length > 0 && before[0].notes > 0, "blok met noten bewaard");
ok(JSON.stringify(after) === JSON.stringify(before), "IndexedDB gelijk na herladen");
ok(shown.length === before.length && shown.every((x) => x !== "noten:0"), "blokken met noten op het scherm na herladen");
// Dubbelklik op het blok na herladen: de piano roll opent dit blok met zijn noten, er komt geen nieuw leeg blok bij.
await p.locator(".clip.mc").first().dblclick();
await p.waitForTimeout(1500);
const roll = await p.locator(".prbody .prn").count();
ok(roll === before[0].notes, `dubbelklik opent het blok met zijn noten (${roll})`);
const later = await stored();
ok(JSON.stringify(later) === JSON.stringify(before), "dubbelklik maakt geen nieuw blok en snijdt niets bij");
await p.screenshot({ path: ".qa-out/site/midireload.png" });
await b.close();
process.exit(fails ? 1 : 0);
