// Regions stap 1 deel 2 (docs/regions-ux.md): kleur, dempen en vergrendelen per region via het regionmenu,
// bewaard na herladen; een vergrendelde region verschuift niet en gaat niet weg met Delete. Zonder geluid.
// node .qa-out/site/regions2.mjs [basis-url]
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const BASE = process.argv[2] ?? "http://localhost:4027";
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
const SR = 44100, n = SR * 8, w = Buffer.alloc(44 + n * 2);
w.write("RIFF", 0); w.writeUInt32LE(36 + n * 2, 4); w.write("WAVE", 8); w.write("fmt ", 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
w.writeUInt32LE(SR, 24); w.writeUInt32LE(SR * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write("data", 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR) * 9000), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "rg2-")), "Take.wav"); writeFileSync(f, w);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
await p.waitForTimeout(2500);
const rgL = p.locator(".lane.trk[data-track]:not(.special) .tl .clip.rg").first();
const box = () => rgL.boundingBox();
// Een pixel van het canvas midden in de naambalk van de region.
const pixel = async () => {
  const r = await box();
  return p.evaluate(([x, y]) => {
    for (const c of document.querySelectorAll(".lanecv canvas")) {
      const b = c.getBoundingClientRect();
      if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
      const dpr = c.width / b.width;
      const d = c.getContext("2d").getImageData(Math.round((x - b.left) * dpr), Math.round((y - b.top) * dpr), 1, 1).data;
      return [d[0], d[1], d[2]];
    }
    return null;
  }, [r.x + r.width / 2, r.y + 8]);
};
const menu = async () => {
  const r = await box();
  await p.mouse.click(r.x + r.width / 2, r.y + r.height - 8, { button: "right" });
  await p.waitForTimeout(300);
};
await p.mouse.move(5, 5);
await p.waitForTimeout(300);
const before = await pixel();

// Kleur: het eerste vakje na "spoorkleur" (rood #e05a4f).
await menu();
ok("kleurvakjes in het menu", (await p.locator(".ctxmenu .rgcolors button").count()) === 24);
await p.locator(".ctxmenu .rgcolors button").nth(1).click();
await p.waitForTimeout(400);
ok("menu dicht na kiezen", (await p.locator(".ctxmenu").count()) === 0);
const deselect = async () => { const r = await box(); await p.mouse.click(r.x + r.width + 300, r.y + r.height - 8); await p.keyboard.press("Escape"); await p.mouse.move(5, 5); await p.waitForTimeout(300); };
await deselect();
const red = await pixel();
ok("naambalk is rood", red && red[0] > 180 && red[1] < 120 && red[2] < 110, `${before} -> ${red}`);

// Dempen: doorschijnend.
await menu();
await p.locator(".ctxmenu button", { hasText: /^Mute region/ }).click();
await p.waitForTimeout(400);
await deselect();
const dim = await pixel();
{ const r = await box(); await p.screenshot({ path: ".qa-out/site/regions2-mute.png", clip: { x: r.x - 10, y: r.y - 10, width: r.width + 40, height: r.height + 20 } }); }
ok("gedempt is doorschijnend", dim && dim[0] < red[0] - 15, `${red} -> ${dim}`);
await menu();
ok("menu zegt Unmute", (await p.locator(".ctxmenu button", { hasText: /^Unmute region/ }).count()) === 1);
await p.keyboard.press("Escape");

// Vergrendelen: slepen doet niets, Delete laat hem staan, Delete in het menu is grijs.
await menu();
await p.locator(".ctxmenu button", { hasText: /^Lock region/ }).click();
await p.waitForTimeout(400);
const r0 = await box();
await p.mouse.move(r0.x + r0.width / 2, r0.y + r0.height - 8);
await p.mouse.down();
await p.mouse.move(r0.x + r0.width / 2 + 200, r0.y + r0.height - 8, { steps: 8 });
await p.mouse.up();
await p.waitForTimeout(400);
const r1 = await box();
ok("vergrendeld: niet verschoven", Math.abs(r1.x - r0.x) < 1, `${r0.x} -> ${r1.x}`);
ok("vergrendeld: wel gekozen", (await rgL.getAttribute("class")).includes("selected"));
await p.keyboard.press("Delete");
await p.waitForTimeout(400);
ok("vergrendeld: Delete laat hem staan", (await p.locator(".clip.rg").count()) === 1);
// Knippen (Mod+E) op de cursor midden in de region: blijft één stuk.
await p.keyboard.press("ControlOrMeta+e");
await p.waitForTimeout(400);
ok("vergrendeld: Mod+E knipt niet", (await p.locator(".clip.rg").count()) === 1);
await menu();
ok("Delete in het menu grijs", await p.locator(".ctxmenu button", { hasText: /^Delete/ }).first().isDisabled());
await p.screenshot({ path: ".qa-out/site/regions2.png" });
await p.keyboard.press("Escape");
if (process.env.DEVLOG) {
  await deselect();
  const tl = await p.locator(".lane.trk[data-track]:not(.special) .tl").first().boundingBox();
  await p.mouse.move(tl.x + 20, tl.y + 20);
  await p.keyboard.down("Control");
  for (let i = 0; i < 3; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(120); }
  await p.keyboard.up("Control");
  await p.evaluate(() => { document.querySelector(".edit").scrollLeft = 0; });
  await p.mouse.move(5, 5);
  await p.waitForTimeout(600);
  const e = await p.locator(".edit").boundingBox();
  await p.screenshot({ path: "public/devlog/regions-look.jpg", type: "jpeg", quality: 88, clip: { x: e.x, y: e.y, width: 560, height: 140 } });
  await p.mouse.move(tl.x + 20, tl.y + 20);
  await p.keyboard.down("Control");
  for (let i = 0; i < 3; i++) { await p.mouse.wheel(0, 120); await p.waitForTimeout(120); }
  await p.keyboard.up("Control");
  await p.evaluate(() => { document.querySelector(".edit").scrollLeft = 0; });
}

// Na herladen nog steeds rood, gedempt en vergrendeld.
await p.waitForTimeout(1500);
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2500);
await p.mouse.move(5, 5);
await menu();
ok("na herladen: Unmute en Unlock", (await p.locator(".ctxmenu button", { hasText: /^Unmute region/ }).count()) === 1 && (await p.locator(".ctxmenu button", { hasText: /^Unlock region/ }).count()) === 1);
ok("na herladen: rood vakje gekozen", (await p.locator(".ctxmenu .rgcolors button.on").count()) === 1 && (await p.locator(".ctxmenu .rgcolors button").nth(1).getAttribute("class")).includes("on"));
await p.keyboard.press("Escape");

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles goed");
process.exit(fails ? 1 : 0);
