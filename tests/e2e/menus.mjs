// Menu's (bugs die al eens terugkwamen):
// - een tweede klik of rechtsklik op dezelfde knop sluit zijn menu (334e2ee, verloren in 4fba341, terug in 0.130.0);
// - rechtsklik op een region en op een lege plek van een spoorkop geeft een menu (testronde 2, 3-12-2026);
// - een hoog menu laag op het scherm staat helemaal in beeld (keepInView-race, 0.133.0).
import { done, importWav, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1500, height: 900 });
await newProject(p);
await importWav(p);

const openMenus = () => p.evaluate(() => [...document.querySelectorAll(".ctxmenu, .drop, .selmenu, .colorpick, .xwin")].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.className.split(" ")[0]).join(","));

// Tweede klik (of rechtsklik) op dezelfde knop sluit.
const cases = [
  ["raster", ".gridbtn", "left"],
  ["View", ".appbar button.m:has-text('View')", "left"],
  ["Setup", ".appbar button.m:has-text('Setup')", "left"],
  ["ingang", ".lane.trk[data-track]:not(.special) .osel", "left"],
  ["kleur", ".lane.trk[data-track]:not(.special) .cb.pick", "left"],
  ["Play (rechts)", ".b.play", "right"],
  ["Record (rechts)", ".b.rec", "right"],
];
for (const [name, sel, button] of cases) {
  const el = p.locator(sel).first();
  if (!(await el.count())) {
    ok(false, `${name}: knop niet gevonden (${sel})`);
    continue;
  }
  await el.click({ button });
  await p.waitForTimeout(250);
  const a = await openMenus();
  await el.click({ force: true, button });
  await p.waitForTimeout(250);
  const c = await openMenus();
  ok(!!a && !c, `${name}: tweede klik sluit`, `[${a}] -> [${c}]`);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(100);
}

// Rechtsklik op een region (onderste helft) en op een lege plek van de spoorkop.
const lane = p.locator(".lane.trk[data-track]:not(.special) > .tl").first();
const lb = await lane.boundingBox();
await p.mouse.click(lb.x + 60, lb.y + lb.height - 8, { button: "right" });
await p.waitForTimeout(300);
ok((await p.locator(".ctxmenu").count()) > 0, "rechtsklik op een region geeft een menu");
await p.keyboard.press("Escape");
const hd = p.locator(".lane.trk[data-track]:not(.special) > .hd").first();
const hb = await hd.boundingBox();
await p.mouse.click(hb.x + hb.width - 40, hb.y + hb.height - 5, { button: "right" });
await p.waitForTimeout(300);
ok((await p.locator(".ctxmenu").count()) > 0, "rechtsklik op een lege plek van de spoorkop geeft een menu");
await p.keyboard.press("Escape");

// Rechtsklik op een lege plek van de baan (achter de region) geeft ook een menu (0.107.0).
await p.mouse.click(lb.x + lb.width - 30, lb.y + lb.height / 2, { button: "right" });
await p.waitForTimeout(300);
ok((await p.locator(".ctxmenu").count()) > 0, "rechtsklik op een lege plek van de baan geeft een menu");
await p.keyboard.press("Escape");

// Een hoog menu, geopend vlak boven de onderrand: helemaal in beeld (en niet boven de rand).
await p.setViewportSize({ width: 1500, height: 620 });
await p.waitForTimeout(400);
const hb2 = await hd.boundingBox();
await p.mouse.click(hb2.x + hb2.width - 40, Math.min(hb2.y + hb2.height - 5, 600), { button: "right" });
await p.waitForTimeout(600);
const r = await p.locator(".ctxmenu").boundingBox();
ok(!!r && r.y >= 0 && r.y + r.height <= 621, "hoog menu laag op het scherm staat in beeld", JSON.stringify(r));
await p.keyboard.press("Escape");

await done(ctx, errors);
