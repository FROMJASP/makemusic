// Command palette (docs/palette.md), headless: Mod+Shift+P opent, typen zoekt, pijltjes en Enter voeren uit, Esc sluit,
// het laatst gebruikte staat bovenaan. DEVLOG=1 bewaart het beeld voor de devlog.
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.removeItem("ohmydaw-palette-recent"));
if (!(await p.getByRole("button", { name: /create/i }).count())) await p.locator(".pj-btn.primary").click();
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
await p.mouse.click(700, 400);
const mod = process.platform === "darwin" ? "Meta" : "Control";
const open = async () => { await p.keyboard.press(`${mod}+Shift+P`); await p.waitForSelector(".cpal-q", { timeout: 3000 }); };
const tracks = () => p.locator(".lane.trk[data-track]:not(.masterlane)").count();

await open();
const all = await p.locator(".cpal-row").count();
ok("opent met de toets, met veel commando's", all > 50, String(all));
ok("de palette zelf staat er niet in", !(await p.locator('.cpal-row[data-cmd-id="commandPalette"]').count()));
await p.keyboard.type("new stereo");
const first = await p.locator(".cpal-row").first().getAttribute("data-cmd-id");
ok("zoeken: New stereo track bovenaan", first === "newStereo", first);
if (process.env.DEVLOG) {
  await p.locator(".cpal-q").fill("track");
  await p.waitForTimeout(200);
  const bb = await p.locator(".cpal").boundingBox();
  await p.screenshot({ path: "public/devlog/palette.jpg", quality: 85, clip: { x: bb.x - 40, y: bb.y - 30, width: bb.width + 80, height: Math.min(860 - bb.y + 30, bb.height + 60) } });
  await p.locator(".cpal-q").fill("new stereo");
}
const before = await tracks();
await p.keyboard.press("Enter");
await p.waitForTimeout(800);
ok("Enter voert uit en sluit", !(await p.locator(".cpal").count()) && (await tracks()) === before + 1, `${before} -> ${await tracks()}`);

// Pijltjes: zoek "zoom", tweede regel is Zoom out of Zoom in; Esc sluit zonder iets te doen.
await open();
ok("laatst gebruikt bovenaan", (await p.locator(".cpal-row").first().getAttribute("data-cmd-id")) === "newStereo");
await p.keyboard.type("zoom");
await p.keyboard.press("ArrowDown");
const sel = await p.locator(".cpal-row.on").getAttribute("data-cmd-id");
ok("pijl omlaag kiest de tweede", sel === (await p.locator(".cpal-row").nth(1).getAttribute("data-cmd-id")), sel);
await p.keyboard.press("Escape");
ok("Esc sluit", !(await p.locator(".cpal").count()));
ok("Esc deed niets", (await tracks()) === before + 1);

// Klik op een regel en klik ernaast.
await open();
await p.keyboard.type("mono");
await p.locator('.cpal-row[data-cmd-id="newMono"]').click();
await p.waitForTimeout(800);
ok("klik voert uit", (await tracks()) === before + 2);
await open();
await p.mouse.click(20, 840);
ok("klik ernaast sluit", !(await p.locator(".cpal").count()));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} mislukt` : "\nAlles goed");
process.exit(fails ? 1 : 0);
