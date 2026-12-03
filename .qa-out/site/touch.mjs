// Aanraken in Edit (useTouch.ts) op een tablet (1180x820, touch): knijpen, twee vingers
// scrollen, lang drukken voor het menu, een region met een vinger verplaatsen, tijd selecteren.
// node .qa-out/site/touch.mjs [wav]   (BASE= voor een andere server)
import { chromium } from "playwright";
const BASE = process.env.BASE ?? "http://localhost:4027";
const WAV = process.argv[2] ?? ".qa-out/site/tone.wav";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await b.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
const cdp = await ctx.newCDPSession(p);
const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) });
const sleep = (ms) => p.waitForTimeout(ms);

await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
ok("pointer: coarse", await p.evaluate(() => matchMedia("(pointer: coarse)").matches));
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await sleep(1500);
await p.locator(".lane.trk[data-track] .hd .nm").first().click();
await p.locator("input[type=file][accept^=audio]").first().setInputFiles(WAV);
await sleep(1500);
ok("tablet-knoppen groot", (await p.locator(".tools .transport .b").first().boundingBox()).height >= 38);

const edit = p.locator(".edit");
const bw = () => p.evaluate(() => { const r = document.querySelector(".clip.rg")?.getBoundingClientRect(); return r ? r.width : 0; });
const tl = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
const cy = tl.y + tl.height * 0.75;

// Knijpen: twee vingers uit elkaar zoomt in.
const w0 = await bw();
const mx = tl.x + 200;
await touch("touchStart", [[mx - 40, cy], [mx + 40, cy]]);
for (let i = 1; i <= 8; i++) { await touch("touchMove", [[mx - 40 - i * 15, cy], [mx + 40 + i * 15, cy]]); await sleep(16); }
await touch("touchEnd", []);
await sleep(300);
const w1 = await bw();
ok("knijpen zoomt in", w1 > w0 * 1.5, `${Math.round(w0)} -> ${Math.round(w1)}`);
ok("geen region verschoven door de tweede vinger", Math.abs((await p.locator(".clip.rg").first().boundingBox()).x - (await p.locator(".lane.trk[data-track] > .tl").first().boundingBox()).x) < 2);

// Twee vingers naar links scrollt de tijdlijn.
const s0 = await edit.evaluate((e) => e.scrollLeft);
await touch("touchStart", [[mx + 300, cy - 20], [mx + 300, cy + 20]]);
for (let i = 1; i <= 8; i++) { await touch("touchMove", [[mx + 300 - i * 25, cy - 20], [mx + 300 - i * 25, cy + 20]]); await sleep(16); }
await touch("touchEnd", []);
await sleep(200);
const s1 = await edit.evaluate((e) => e.scrollLeft);
ok("twee vingers scrollen", s1 - s0 > 150, `${s0} -> ${s1}`);
await edit.evaluate((e) => (e.scrollLeft = 0));
await sleep(200);

// Een vinger: region verplaatsen (onderste helft).
const r0 = await p.locator(".clip.rg").first().boundingBox();
const ry = r0.y + r0.height * 0.8;
await touch("touchStart", [[r0.x + 30, ry]]);
for (let i = 1; i <= 10; i++) { await touch("touchMove", [[r0.x + 30 + i * 12, ry]]); await sleep(16); }
await touch("touchEnd", []);
await sleep(400);
const r1 = await p.locator(".clip.rg").first().boundingBox();
ok("region verplaatst met een vinger", r1.x - r0.x > 60, `${Math.round(r0.x)} -> ${Math.round(r1.x)}`);

// Lang drukken op de region: het menu, met Split.
await touch("touchStart", [[r1.x + r1.width * 0.4, ry]]);
await sleep(700);
await touch("touchEnd", []);
await sleep(300);
const menu = p.locator(".ctxmenu");
ok("lang drukken opent het menu", (await menu.count()) > 0);
await p.screenshot({ path: ".qa-out/site/touch-menu.png" });
const split = menu.locator("button", { hasText: /^Split/ });
ok("Split in het menu", (await split.count()) > 0 && !(await split.first().isDisabled()));
if (await split.count() && !(await split.first().isDisabled())) await split.first().tap();
await sleep(400);
ok("geknipt op de vinger", (await p.locator(".clip.rg").count()) === 2, String(await p.locator(".clip.rg").count()));

await sleep(400);
// Een vinger: tijd selecteren.
// Bovenste helft van een region selecteert tijd (Smart Tool).
const ly = r1.y + r1.height * 0.3;
const lx = r1.x + 20;
await touch("touchStart", [[lx, ly]]);
for (let i = 1; i <= 8; i++) { await touch("touchMove", [[lx + i * 40, ly]]); await sleep(16); }
await touch("touchEnd", []);
await sleep(300);
ok("tijd geselecteerd met een vinger", (await p.locator(".selr").count()) > 0);
await p.screenshot({ path: ".qa-out/site/touch.png" });
await b.close();
console.log(fails ? `${fails} fout` : "alles goed");
process.exit(fails ? 1 : 0);
