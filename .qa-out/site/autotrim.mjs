// Automation Trim en Off, headless (browserpad): twee punten in de volumebaan, Trim kiezen, bij stilstand de fader
// verzetten schuift de hele lijn even ver (de vorm blijft), Off laat de lijn staan maar de fader volgt hem niet meer,
// en beide standen staan in het project. DEVLOG=1 maakt public/devlog/autotrim.jpg.
import { chromium } from "playwright";
const base = process.env.BASE ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => { fails++; console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/local/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const project = () => p.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data;
});
const track = async () => (await project())?.tracks?.[0];
const vols = async () => ((await track())?.automation?.volume ?? []).map((x) => x.v);

const head = p.locator(".lane.trk[data-track]:not(.masterlane) > .hd").first();
const fader = head.locator(".mfader").first();
const lane = p.locator(".lane.trk.autolane").first();
const modeOfLane = () => lane.locator("button.am").innerText();
const rightClickHead = async () => {
  const hb = await head.boundingBox();
  await p.mouse.click(hb.x + 8, hb.y + hb.height - 4, { button: "right" });
};
await rightClickHead();
await p.locator(".ctxmenu button", { hasText: "Show automation" }).click();
await p.waitForTimeout(300);
ok("baan open", (await lane.count()) === 1);

// Twee punten: een hoog en een laag.
const box = await lane.locator(".autobox svg").first().boundingBox();
await p.mouse.click(box.x + 72 * 1 + 10, box.y + box.height * 0.3);
await p.waitForTimeout(250);
await p.mouse.click(box.x + 72 * 3 + 10, box.y + box.height * 0.6);
await p.waitForTimeout(1200);
const v0 = await vols();
ok("twee punten", v0.length === 2, JSON.stringify(v0));

// Trim kiezen in het menu van de baan.
await lane.locator("button.am").click();
await p.locator(".ctxmenu .choice button", { hasText: /^Trim$/ }).first().click();
await p.waitForTimeout(400);
ok("baan toont Trim", (await modeOfLane()) === "Trim", await modeOfLane());

// Bij stilstand de fader omlaag: de hele lijn zakt even ver.
await p.mouse.click(box.x + 72 * 6, 120); // cursor ergens, niets geselecteerd
const fb = await fader.boundingBox();
const vertical = fb.height > fb.width;
const capP = async () => Number(await fader.locator(".knob").evaluate((el) => getComputedStyle(el).getPropertyValue("--p")));
const at = (f) => (vertical ? [fb.x + fb.width / 2, fb.y + fb.height * (1 - f)] : [fb.x + fb.width * f, fb.y + fb.height / 2]);
const c0 = await capP();
await p.mouse.move(...at(c0));
await p.mouse.down();
for (let i = 1; i <= 10; i++) { await p.mouse.move(...at(c0 - i * 0.02)); await p.waitForTimeout(20); }
await p.mouse.up();
await p.waitForTimeout(1200);
const v1 = await vols();
const d0 = v1[0] - v0[0];
const d1 = v1[1] - v0[1];
ok("twee punten blijven", v1.length === 2, JSON.stringify(v1));
ok("lijn zakte", d0 < -0.5, String(d0));
ok("vorm blijft (zelfde verschil)", Math.abs(d0 - d1) < 0.05, `${d0} ${d1}`);
ok("modus trim in het project", (await track())?.autoMode === "trim", (await track())?.autoMode);

if (process.env.DEVLOG) {
  const e = await p.locator(".edit").boundingBox();
  const lb = await lane.boundingBox();
  await lane.locator("button.am").click();
  await p.waitForTimeout(250);
  await p.screenshot({ path: "public/devlog/autotrim.jpg", type: "jpeg", quality: 85, clip: { x: e.x, y: Math.max(e.y, lb.y - 120), width: e.width, height: 300 } });
  await p.keyboard.press("Escape");
}

// Off: de lijn blijft, de fader volgt hem niet meer.
await lane.locator("button.am").click();
await p.locator(".ctxmenu .choice button", { hasText: /^Off$/ }).first().click();
await p.waitForTimeout(800);
ok("baan toont Off", (await modeOfLane()) === "Off", await modeOfLane());
ok("modus off in het project", (await track())?.autoMode === "off", (await track())?.autoMode);
ok("lijn bewaard", (await vols()).length === 2, JSON.stringify(await vols()));
// De fader is nu vrij: slepen zet het spoorvolume, niet de lijn.
const before = JSON.stringify(await vols());
const vol0 = (await track())?.volumeDb ?? 0;
const c1 = await capP();
await p.mouse.move(...at(c1));
await p.mouse.down();
for (let i = 1; i <= 8; i++) { await p.mouse.move(...at(c1 + i * 0.02)); await p.waitForTimeout(20); }
await p.mouse.up();
await p.waitForTimeout(1200);
ok("Off: fader schrijft niet in de lijn", JSON.stringify(await vols()) === before, JSON.stringify(await vols()));
ok("Off: fader zet het spoorvolume", ((await track())?.volumeDb ?? 0) !== vol0, String((await track())?.volumeDb));

await b.close();
console.log(fails ? `${fails} FOUT` : "ALLES OK");
process.exit(fails ? 1 : 0);
