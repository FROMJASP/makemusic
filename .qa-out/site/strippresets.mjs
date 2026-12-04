// Strook-presets (docs/strippresets.md) headless: een preset op een spoor zetten (inserts met nieuwe id's, fader en pan),
// de strook van een spoor bewaren, in de Mix via het naambordje, en weggooien met een rode bevestiging.
// DEVLOG=1 maakt public/devlog/strippresets.jpg.
import { chromium } from "playwright";
const base = process.env.BASE ?? "http://localhost:4027";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };

await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => {
  localStorage.removeItem("ohmydaw-layout");
  localStorage.removeItem("makemusic-hotkeys-v1");
  localStorage.setItem("ohmydaw-strip-presets", JSON.stringify([{ id: "pre-vox", name: "Lead vocal", strip: {
    inserts: [{ id: "x1", type: "eq", params: { b1on: 1, b1freq: 90 } }, { id: "x2", type: "comp", params: { threshold: -18, ratio: 3 } }],
    sends: [], volumeDb: -6, pan: 0.5,
  } }]));
});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const project = () => p.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data;
});
const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem("ohmydaw-strip-presets") ?? "[]"));
const heads = p.locator(".lane.trk[data-track]:not(.masterlane) > .hd");
const menuClick = (text) => p.locator(".ctxmenu button", { hasText: text }).first().evaluate((e) => e.click());

// Op het eerste spoor zetten via de spoorkop.
await heads.first().locator(".nm").click({ button: "right" });
await p.waitForTimeout(200);
ok("menu toont de preset", (await p.locator(".ctxmenu button", { hasText: "Lead vocal" }).count()) === 1);
if (process.env.DEVLOG) {
  const m = await p.locator(".ctxmenu").boundingBox();
  const h = await heads.first().boundingBox();
  const x = Math.max(0, Math.min(h.x, m.x) - 10), y = Math.max(0, Math.min(h.y, m.y) - 10);
  await p.screenshot({ path: "public/devlog/strippresets.jpg", type: "jpeg", quality: 85, clip: { x, y, width: Math.max(h.x + h.width, m.x + m.width) - x + 10, height: Math.max(h.y + h.height, m.y + m.height) - y + 10 } });
}
await menuClick("Lead vocal");
await p.waitForTimeout(1200);
let tr = (await project()).tracks[0];
ok("inserts gezet met nieuwe id's", JSON.stringify(tr.inserts?.map((e) => e.type)) === '["eq","comp"]' && !tr.inserts.some((e) => e.id === "x1" || e.id === "x2"), JSON.stringify(tr.inserts));
ok("fader en pan", tr.volumeDb === -6 && tr.pan === 0.5, JSON.stringify([tr.volumeDb, tr.pan]));

// De strook bewaren onder een eigen naam.
await heads.first().locator(".nm").click({ button: "right" });
await menuClick("Save strip as preset");
await p.locator(".asktext").fill("My strip");
await p.keyboard.press("Enter");
await p.waitForTimeout(400);
let st = await stored();
ok("bewaard", st.length === 2 && st[1].name === "My strip" && st[1].strip.volumeDb === -6 && st[1].strip.inserts.length === 2, JSON.stringify(st.map((x) => x.name)));

// In de Mix: het naambordje heeft dezelfde regels.
await p.keyboard.press("Tab");
await p.waitForTimeout(500);
await p.locator(".mixer:not(.inspector) .strip[data-movable]").first().locator(".plate").click({ button: "right" });
await p.waitForTimeout(200);
ok("Mix: preset in het menu", (await p.locator(".ctxmenu button", { hasText: "My strip" }).count()) === 1);

// Weggooien: tweede menu, rode bevestiging.
await menuClick("Delete a strip preset");
await p.waitForTimeout(300);
await menuClick("My strip");
await p.waitForTimeout(200);
ok("rode bevestiging", (await p.locator(".ask .b.danger").count()) === 1);
await p.locator(".ask .b.danger").click();
await p.waitForTimeout(300);
st = await stored();
ok("weggegooid", st.length === 1 && st[0].id === "pre-vox", JSON.stringify(st.map((x) => x.name)));
ok("weggegooid telt overal", (await p.evaluate(() => localStorage.getItem("ohmydaw-presets-deleted") ?? "")).includes(st.length === 1 ? "pre-" : "x"));

await b.close();
console.log(fails ? `${fails} FOUT` : "alles goed");
process.exit(fails ? 1 : 0);
