// MIDI-blok na herladen (0.114.0): een dubbelklik op een bestaand blok maakte soms een nieuw leeg blok
// eroverheen (het oude werd bijgesneden, de piano roll opende leeg). Blok met noten in IndexedDB,
// herladen, dubbelklik: de piano roll toont de noten en er komt geen blok bij.
import { BASE, done, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1500, height: 900 });
const { url, id } = await newProject(p);
const stored = () => p.evaluate(async (id) => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic", 2); r.onsuccess = () => res(r.result); });
  const pr = await new Promise((res) => { const t = db.transaction("projects").objectStore("projects").get(id); t.onsuccess = () => res(t.result); });
  return Object.values(pr?.data?.midiClips ?? {}).flat().map((c) => ({ id: c.id, notes: (c.notes ?? []).length, start: c.start, bars: c.bars }));
}, id);

// Een blok: dubbelklik op de lege baan.
const tl = p.locator(".lane.trk[data-track]:not(.special) > .tl").first();
const bb = await tl.boundingBox();
await p.mouse.dblclick(bb.x + 30, bb.y + bb.height / 2);
await p.waitForTimeout(1500);
// Noten erin zoals een bewaard project ze heeft: weg van de pagina, IndexedDB bijwerken, terug.
await p.goto(`${BASE}/studio/`, { waitUntil: "networkidle" });
await p.evaluate(async (id) => {
  const db = await new Promise((res) => { const r = indexedDB.open("makemusic", 2); r.onsuccess = () => res(r.result); });
  const pr = await new Promise((res) => { const t = db.transaction("projects").objectStore("projects").get(id); t.onsuccess = () => res(t.result); });
  for (const list of Object.values(pr.data.midiClips ?? {})) for (const c of list) c.notes = [
    { id: "a", pitch: 60, start: 0, length: 1, vel: 100 }, { id: "b", pitch: 64, start: 1, length: 1, vel: 100 }, { id: "c", pitch: 67, start: 2, length: 1, vel: 100 },
  ];
  await new Promise((res) => { const t = db.transaction("projects", "readwrite"); t.objectStore("projects").put(pr, id); t.oncomplete = res; });
}, id);
await p.goto(url, { waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2500);
const before = await stored();
ok(before.length === 1 && before[0].notes === 3, "blok met 3 noten bewaard", JSON.stringify(before));
const dots = await p.evaluate(() => [...document.querySelectorAll(".clip.mc")].map((e) => e.querySelectorAll("svg.notes > *").length));
ok(dots.length === 1 && dots[0] === 3, "blok toont de noten na herladen", JSON.stringify(dots));

await p.locator(".clip.mc").first().dblclick();
await p.waitForTimeout(1500);
const roll = await p.locator(".prbody .prn").count();
ok(roll === 3, "dubbelklik opent de piano roll met de noten", String(roll));
ok(JSON.stringify(await stored()) === JSON.stringify(before), "dubbelklik maakt geen nieuw blok en snijdt niets bij");

await done(ctx, errors);
