// Capture (src/lib/capture.ts, zoals Pro Tools Cmd+R): de tijdselectie wordt een clip in de Clips-lijst met een
// naam die je kiest; de tijdlijn verandert niet. De clip sleep je (of zet je met Enter) op een spoor, dan is het
// alleen dat stuk. Ook via het regionmenu; Esc in de naamvraag maakt niets; "Remove from Clips" haalt hem weg.
import { ENGINE, appInit, done, importWav, newProject, ok, open } from "./lib.mjs";

const APP = process.env.APP ? process.env.APP === "1" : ENGINE === "webkit";
const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript(() => localStorage.setItem("ohmydaw-test", "1"));
const { url } = await newProject(p);
if (APP) {
  await ctx.addInitScript(appInit);
  await p.goto(url, { waitUntil: "networkidle" });
  await p.waitForTimeout(2000);
}
await importWav(p);
const cmd = (id) => p.evaluate((x) => window.__ohmydawTest.cmd(x), id);
const lanes = () => p.evaluate(() => [...new Set([...document.querySelectorAll(".lane.trk[data-track]:not(.special)")].map((e) => e.getAttribute("data-track")))]);
const regionsOn = (id) => p.locator(`.lane.trk[data-track="${id}"] > .tl .clip.rg`).count();
// Inzoomen, zodat de region breed genoeg is voor een selectie in het midden.
for (let i = 0; i < 4; i++) await cmd("zoomIn");
await p.waitForTimeout(800);
const [t1] = await lanes();
const before = await regionsOn(t1);
ok(before === 1, "één region na importeren", before);
const rg = await p.locator(`.lane.trk[data-track="${t1}"] > .tl .clip.rg`).first().boundingBox();

// Tijdselectie: slepen in de bovenste helft van de region.
const sy = rg.y + rg.height * 0.3;
await p.mouse.move(rg.x + rg.width * 0.25, sy);
await p.mouse.down();
await p.mouse.move(rg.x + rg.width * 0.4, sy, { steps: 4 });
await p.mouse.move(rg.x + rg.width * 0.6, sy, { steps: 4 });
await p.mouse.up();
await p.waitForTimeout(300);

// Esc in de naamvraag: niets.
await cmd("capture");
await p.locator(".asktext").waitFor({ timeout: 3000 });
ok(/-01$/.test(await p.locator(".asktext").inputValue()), "voorstel met volgnummer", await p.locator(".asktext").inputValue());
await p.keyboard.press("Escape");
await p.waitForTimeout(300);

await cmd("toggleBrowser");
await p.waitForTimeout(300);
await p.locator('.brw .pl[data-place="clips"]').click();
await p.waitForTimeout(300);
const rows = () => p.locator(".clipslist .clrow").count();
ok((await rows()) === 1, "Esc: geen nieuwe clip", await rows());

// Capture met een naam.
await cmd("capture");
await p.locator(".asktext").waitFor({ timeout: 3000 });
await p.locator(".asktext").fill("Riff");
await p.keyboard.press("Enter");
await p.waitForTimeout(500);
ok((await rows()) === 2, "Capture: een clip erbij", await rows());
const riff = p.locator(".clipslist .clrow", { hasText: "Riff" });
ok((await riff.count()) === 1 && (await riff.locator(".cldot.cap").count()) === 1, "clip Riff staat er, gemerkt als capture");
ok((await regionsOn(t1)) === before, "de tijdlijn is niet veranderd", await regionsOn(t1));

// Op een nieuw spoor zetten: kiezen en Enter (op het gekozen spoor, de cursor).
await cmd("newMono");
await p.waitForTimeout(600);
const [, t2] = await lanes();
await p.locator(`.lane.trk[data-track="${t2}"] .hd .nm`).first().click();
await riff.click();
await p.keyboard.press("Enter");
await p.waitForTimeout(600);
ok((await regionsOn(t2)) === 1, "clip op het tweede spoor gezet", await regionsOn(t2));
const w1 = (await p.locator(`.lane.trk[data-track="${t1}"] > .tl .clip.rg`).first().boundingBox()).width;
const w2 = (await p.locator(`.lane.trk[data-track="${t2}"] > .tl .clip.rg`).first().boundingBox()).width;
ok(w2 > 10 && w2 < w1 * 0.75, "alleen het stuk van de selectie", `${w2.toFixed(1)} px, hele region ${w1.toFixed(1)} px`);

// Slepen uit de Clips naar het tweede spoor, verder naar rechts.
if (ENGINE === "chromium") {
  const tl2 = p.locator(`.lane.trk[data-track="${t2}"] > .tl`).first();
  const box = await tl2.boundingBox();
  await riff.dragTo(tl2, { targetPosition: { x: Math.min(box.width - 20, 400), y: box.height / 2 } });
  await p.waitForTimeout(600);
  ok((await regionsOn(t2)) === 2, "slepen uit de Clips legt hem neer", await regionsOn(t2));
}

// Beeld voor de devlog (DEVLOG=1): de selectie, de nieuwe clip in de Clips en hem op het tweede spoor.
if (process.env.DEVLOG) {
  for (const x of await p.locator(".toasts .x").all()) await x.click().catch(() => {});
  await riff.click();
  await p.waitForTimeout(300);
  await p.screenshot({ path: "public/devlog/capture.jpg", type: "jpeg", quality: 82, clip: { x: 0, y: 0, width: 1600, height: 300 } });
}

// Regionmenu: Capture… van de hele region (zonder selectie).
await p.keyboard.press("Escape");
// De Browser staat open en schuift de tijdlijn op: de region opnieuw meten.
await cmd("toggleBrowser");
await p.waitForTimeout(300);
Object.assign(rg, await p.locator(`.lane.trk[data-track="${t1}"] > .tl .clip.rg`).first().boundingBox());
await p.mouse.click(rg.x + rg.width + 200, rg.y + rg.height - 6);
await p.waitForTimeout(200);
await p.mouse.click(rg.x + 30, rg.y + rg.height - 8, { button: "right" });
await p.waitForTimeout(300);
const item = p.locator(".ctxmenu button, .ctxmenu [role=menuitem]", { hasText: /^Capture…/ }).first();
ok((await item.count()) === 1, "Capture… in het regionmenu");
if (await item.count()) {
  await item.click();
  await p.locator(".asktext").waitFor({ timeout: 3000 });
  await p.keyboard.press("Enter");
  await p.waitForTimeout(500);
  await cmd("toggleBrowser");
  await p.waitForTimeout(400);
  ok((await rows()) === 3, "regionmenu: nog een clip", await rows());
}

// Weghalen uit de Clips.
await riff.click({ button: "right" });
await p.waitForTimeout(200);
await p.locator(".ctxmenu button, .ctxmenu [role=menuitem]", { hasText: "Remove from Clips" }).first().click();
await p.waitForTimeout(400);
ok((await p.locator(".clipslist .clrow", { hasText: "Riff" }).count()) === 0, "Remove from Clips haalt hem weg");
ok((await regionsOn(t2)) >= 1, "wat al op de tijdlijn lag blijft liggen");

// Undo zet hem terug.
await cmd("undo");
await p.waitForTimeout(400);
ok((await p.locator(".clipslist .clrow", { hasText: "Riff" }).count()) === 1, "Undo zet de clip terug");

await done(ctx, errors);
