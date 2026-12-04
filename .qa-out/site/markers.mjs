// Markers (docs/markers.md) headless: de liniaal aanzetten, markers zetten met M, dubbelklik en de lijst, naar marker n
// met Alt+cijfer, volgende en vorige, slepen, hernoemen, kleur, en alles bewaard in het project. DEVLOG=1 maakt
// public/devlog/markers.jpg.
import { chromium } from "playwright";
const base = process.env.BASE ?? "http://localhost:4027";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };

await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const project = () => p.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data;
});
const marks = async () => (await project())?.markers?.map((m) => [m.num, m.at, m.name, m.color ?? null]) ?? [];

// De liniaal aan via rechtsklik op een liniaal.
await p.locator(".lane.ruler.first .tl").click({ button: "right" });
await p.locator(".ctxmenu button", { hasText: /^Markers$/ }).click();
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
const lane = p.locator(".tl.mkrlane");
ok("markerliniaal zichtbaar", await lane.isVisible());
const L = await lane.boundingBox();
const bw = 72;
const bars = await p.locator(".lane.ruler.first .tl").boundingBox();
const curAt = async () => ((await p.locator(".cursor").first().boundingBox()).x - L.x) / bw;

// M op de cursor (maat 0), dan de cursor op maat 2 en nog een M, dan dubbelklik op maat 4 van de markerliniaal.
await p.keyboard.press("m");
await p.mouse.click(L.x + bw * 2 + 1, bars.y + bars.height / 2);
await p.waitForTimeout(200);
await p.keyboard.press("m");
await p.mouse.dblclick(L.x + bw * 4 + 1, L.y + L.height - 3);
await p.waitForTimeout(1200);
ok("drie markers met nummers 1, 2, 3", JSON.stringify(await marks()) === JSON.stringify([[1, 0, "Marker 1", null], [2, 2, "Marker 2", null], [3, 4, "Marker 3", null]]), JSON.stringify(await marks()));
ok("drie vlaggetjes op de liniaal", (await p.locator(".mkr").count()) === 3);

// Naar marker n, volgende en vorige.
await p.keyboard.press("Alt+3");
await p.waitForTimeout(200);
ok("Alt+3 naar maat 4", Math.abs((await curAt()) - 4) < 0.05, String(await curAt()));
await p.keyboard.press("Alt+Comma");
await p.waitForTimeout(200);
ok("vorige marker: maat 2", Math.abs((await curAt()) - 2) < 0.05, String(await curAt()));
await p.keyboard.press("Alt+Period");
await p.waitForTimeout(200);
ok("volgende marker: maat 4", Math.abs((await curAt()) - 4) < 0.05, String(await curAt()));

// Marker 3 slepen van maat 4 naar maat 6 (op het raster).
const m3 = await p.locator('.mkr[data-marker="3"]').boundingBox();
await p.mouse.move(m3.x + 4, m3.y + m3.height / 2);
await p.mouse.down();
await p.mouse.move(m3.x + 4 + bw, m3.y + m3.height / 2, { steps: 5 });
await p.mouse.move(m3.x + 4 + bw * 2 + 3, m3.y + m3.height / 2, { steps: 5 });
await p.mouse.up();
await p.waitForTimeout(1200);
ok("slepen naar maat 6", (await marks())[2]?.[1] === 6, JSON.stringify(await marks()));

// Hernoemen met dubbelklik, kleur via het menu.
await p.locator('.mkr[data-marker="2"]').dblclick();
await p.locator(".asktext").fill("Chorus");
await p.keyboard.press("Enter");
await p.locator('.mkr[data-marker="2"]').click({ button: "right" });
await p.locator(".ctxmenu .rgcolors button").nth(3).click();
await p.waitForTimeout(1200);
ok("hernoemd en gekleurd", JSON.stringify((await marks())[1]) === JSON.stringify([2, 2, "Chorus", "#4fd3b5"]), JSON.stringify(await marks()));

// De lijst: drie rijen, een klik gaat erheen.
await p.keyboard.press("Meta+Alt+k");
await p.waitForTimeout(300);
ok("lijst met drie rijen", (await p.locator(".mkl .mkl-row").count()) === 3);
await p.locator('.mkl .mkl-row[data-marker="1"]').click();
await p.waitForTimeout(200);
ok("klik in de lijst naar maat 0", Math.abs(await curAt()) < 0.05, String(await curAt()));

if (process.env.DEVLOG) {
  await p.mouse.click(L.x + bw * 2.5, bars.y + bars.height / 2);
  await p.waitForTimeout(300);
  const e = await p.locator(".edit").boundingBox();
  await p.screenshot({ path: "public/devlog/markers.jpg", type: "jpeg", quality: 85, clip: { x: e.x, y: e.y, width: Math.min(1100, e.width), height: 330 } });
}
await p.keyboard.press("Escape");

// Weggooien via het menu.
await p.locator('.mkr[data-marker="1"]').click({ button: "right" });
await p.locator(".ctxmenu button", { hasText: "Delete marker" }).click();
await p.waitForTimeout(1200);
ok("marker 1 weg, de rest houdt zijn nummer", JSON.stringify((await marks()).map((m) => m[0])) === "[2,3]", JSON.stringify(await marks()));

await b.close();
console.log(fails ? `${fails} FOUT` : "alles goed");
process.exit(fails ? 1 : 0);
