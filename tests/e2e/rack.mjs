// Het rack (docs/rack.md): alle inserts van één spoor als kolommen. Toevoegen met +, bypass, volgorde slepen,
// A/B, richting, los en vast, sluiten en terug na herladen. Per workspace: een klik op een insert opent het
// rack (Layout.opens.insert) en de Mix in een eigen venster (Layout.opens.mixer).
import { done, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript(() => localStorage.setItem("ohmydaw-test", "1"));
const { url } = await newProject(p);
const cmd = (id) => p.evaluate((x) => window.__ohmydawTest.cmd(x), id);
const cols = () => p.locator(".rack .rkcol").count();
const names = () => p.locator(".rack .rkcol .rkt").allInnerTexts();

await p.locator(".lane.trk[data-track]:not(.special) .hd .nm").first().click();
await cmd("rack");
await p.waitForTimeout(300);
ok((await p.locator(".rack").count()) === 1, "commando rack opent het rack");
ok((await cols()) === 0, "nog geen inserts");

async function add(name) {
  await p.locator(".rack .rkadd").click();
  await p.locator(".ctxmenu button", { hasText: new RegExp(`^${name}$`) }).first().click();
  await p.waitForTimeout(300);
  // Toevoegen opent ook het losse venster; dat dicht.
  if (await p.locator(".fxwin").count()) await p.locator(".fxwin .wt button[aria-label]").last().click();
  await p.waitForTimeout(200);
}
await add("EQ");
await add("Compressor");
await add("Delay");
ok((await cols()) === 3, "drie kolommen", await cols());
ok(JSON.stringify(await names()) === JSON.stringify(["EQ", "Compressor", "Delay"]), "op volgorde", (await names()).join(","));
ok((await p.locator(".rack .rkcol").nth(1).locator(".fxp").count()) > 2, "de compressor toont zijn knoppen in de kolom");

// Bypass.
await p.locator(".rack .rkcol").nth(1).locator(".rkpow").click();
await p.waitForTimeout(200);
ok(await p.locator(".rack .rkcol").nth(1).evaluate((e) => e.classList.contains("byp")), "bypass in de kop");

// Volgorde slepen: Delay voor EQ.
const grip = await p.locator(".rack .rkcol").nth(2).locator(".rkgrip").boundingBox();
const first = await p.locator(".rack .rkcol").nth(0).boundingBox();
await p.mouse.move(grip.x + 3, grip.y + 5);
await p.mouse.down();
await p.mouse.move(first.x + 40, grip.y + 5, { steps: 8 });
await p.mouse.move(first.x + 10, grip.y + 5, { steps: 4 });
ok((await p.locator(".rack .rkdrop").count()) === 1, "een streep waar hij landt");
await p.mouse.up();
await p.waitForTimeout(300);
ok(JSON.stringify(await names()) === JSON.stringify(["Delay", "EQ", "Compressor"]), "Delay naar voren gesleept", (await names()).join(","));

// A/B op de compressor (nu de derde): naar B en terug.
const ab = p.locator(".rack .rkcol").nth(2).locator(".abswitch");
await ab.locator("button", { hasText: /^B$/ }).click();
await p.waitForTimeout(200);
ok((await ab.locator("button.on", { hasText: /^B$/ }).count()) === 1, "A/B: B klinkt");

// Richting, los en terug.
await p.locator(".rack .rkdir button").nth(1).click();
await p.waitForTimeout(200);
ok((await p.locator(".rack.vert").count()) === 1, "onder elkaar");
await p.locator(".rack .rkhead button", { hasText: "⧉" }).click();
await p.waitForTimeout(200);
ok((await p.locator(".rack.float").count()) === 1, "los venster");
await p.locator(".rack .rkhead button", { hasText: "▁" }).click();
await p.waitForTimeout(200);
ok((await p.locator(".rack.dock").count()) === 1, "weer onderin");

// Weghalen.
await p.locator(".rack .rkcol").nth(0).locator(".rkx").click();
await p.waitForTimeout(200);
ok((await cols()) === 2, "weghalen met ×", await cols());

// Herladen: het rack staat er nog (bewaard in het project), met dezelfde richting.
await p.waitForTimeout(1500);
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2000);
ok((await p.locator(".rack.vert").count()) === 1 && (await cols()) === 2, "na herladen terug", await cols());

// Sluiten.
await p.locator(".rack .rkhead button[aria-label]").last().click();
await p.waitForTimeout(200);
ok((await p.locator(".rack").count()) === 0, "sluiten met ×");

// Workspace: een insert opent het rack (vanuit de Mix).
await p.evaluate(() => {
  const l = JSON.parse(localStorage.getItem("ohmydaw-layout") ?? "{}");
  localStorage.setItem("ohmydaw-layout", JSON.stringify({ ...l, v: 1, left: l.left ?? [], right: l.right ?? [], opens: { insert: "rack", mixer: "view" }, updatedAt: Date.now() }));
});
await p.goto(url, { waitUntil: "networkidle" });
await p.waitForTimeout(2000);
await cmd("showMix");
await p.waitForTimeout(500);
await p.locator(".mixer .slot.fx.on").nth(1).click();
await p.waitForTimeout(400);
ok((await p.locator(".rack").count()) === 1, "klik op een insert opent het rack");
ok((await p.locator(".rack .rkcol.focus").count()) === 1, "met die insert in beeld");
ok((await p.locator(".fxwin").count()) === 0, "geen los venster");
// Het eigen venster kan nog wel, via het insertmenu.
await p.locator(".mixer .slot.fx.on").nth(1).click({ button: "right" });
await p.locator(".ctxmenu button", { hasText: /^Open/ }).first().click();
await p.waitForTimeout(300);
ok((await p.locator(".fxwin").count()) === 1, "Open in het menu opent toch het eigen venster");
await p.keyboard.press("Escape");

// Workspace: de Mix in een eigen venster. Het hoofdvenster blijft Edit.
await cmd("showEdit");
await p.evaluate(() => {
  const l = JSON.parse(localStorage.getItem("ohmydaw-layout") ?? "{}");
  localStorage.setItem("ohmydaw-layout", JSON.stringify({ ...l, opens: { insert: "window", mixer: "window" }, updatedAt: Date.now() }));
});
await p.goto(url, { waitUntil: "networkidle" });
await p.waitForTimeout(2000);
const pages = ctx.pages().length;
const popup = ctx.waitForEvent("page", { timeout: 4000 }).catch(() => null);
await cmd("showMix");
const got = await popup;
await p.waitForTimeout(500);
ok(!!got || ctx.pages().length > pages, "showMix opent een eigen Mix-venster");
ok((await p.locator(".mixer").count()) === 0, "het hoofdvenster blijft Edit");

await done(ctx, errors);
