// De browser (5-12-2026): Clips staat alleen nog in de browser (de hele lijst: hernoemen, stukken, Capture),
// favorieten met zeven gekleurde labels (rechtsklik of 1 tot 7, een eigen plek per label, hernoemen), en een
// samplemap gaat weg via rechtsklik > Remove from Browser met een melding plus Undo (geen kruisje meer).
import { mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENGINE, done, importWav, newProject, ok, open, wav } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript(() => localStorage.setItem("ohmydaw-test", "1"));
await newProject(p);
await importWav(p);
const cmd = (id) => p.evaluate((x) => window.__ohmydawTest.cmd(x), id);

ok((await p.locator(".dtab button", { hasText: "CLIPS" }).count()) === 0, "geen tab CLIPS meer in het zijpaneel");
await cmd("toggleBrowser");
await p.waitForTimeout(300);
await p.locator('.brw .pl[data-place="clips"]').click();
await p.waitForTimeout(300);
const row = p.locator(".brw .clipslist .clrow").first();
ok((await p.locator(".brw .clipslist .clrow").count()) === 1, "Clips in de browser toont de take");
ok((await p.locator(".brw .clipslist .clmode button").count()) === 2, "stand bestanden en stukken");
ok((await p.locator(".brw .clipslist .clq").count()) === 0, "geen tweede zoekveld (de browser zoekt)");

// Hernoemen met dubbelklik op de naam.
await row.locator(".clname").dblclick();
await p.locator(".brw .clipslist input.clname").fill("Bass DI");
await p.keyboard.press("Enter");
await p.waitForTimeout(300);
ok((await row.locator(".clname").textContent()) === "Bass DI", "hernoemen in de browser");

// Label via rechtsklik.
await row.click({ button: "right" });
await p.locator(".ctxmenu .lblpick button").first().click();
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
ok((await row.locator(".lbldots i").count()) === 1, "label 1 staat op de clip");
ok((await p.locator('.brw .pl[data-place="col:1"]').count()) === 1, "label 1 heeft een eigen plek");

// Label via de toets 2 op de gekozen clip.
await row.click();
await p.keyboard.press("2");
await p.waitForTimeout(300);
ok((await row.locator(".lbldots i").count()) === 2, "toets 2 zet label 2 erbij");
await p.keyboard.press("2");
await p.waitForTimeout(300);
ok((await row.locator(".lbldots i").count()) === 1, "nog eens 2 haalt hem weg");

// Een effect een label geven en de plek openen.
await p.locator('.brw .pl[data-place="effects"]').click();
await p.locator(".brw .br.device").first().click({ button: "right" });
await p.locator(".ctxmenu .lblpick button").nth(2).click();
await p.keyboard.press("Escape");
await p.locator('.brw .pl[data-place="col:3"]').click();
await p.waitForTimeout(300);
ok((await p.locator(".brw .blist .br.device").count()) === 1, "plek van label 3 toont het effect");
await p.locator('.brw .pl[data-place="col:1"]').click();
await p.waitForTimeout(300);
ok((await p.locator(".brw .blist .br.clip", { hasText: "Bass DI" }).count()) === 1, "plek van label 1 toont de clip");

// Label hernoemen via rechtsklik op de plek.
await p.locator('.brw .pl[data-place="col:1"]').click({ button: "right" });
await p.locator(".ctxmenu").getByText("Rename label").click();
await p.locator(".asktext").fill("Keepers");
await p.keyboard.press("Enter");
await p.waitForTimeout(300);
ok((await p.locator('.brw .pl[data-place="col:1"]').textContent()).includes("Keepers"), "label hernoemd");

// Een samplemap (gewoon mapvenster): geen kruisje, rechtsklik weghalen met Undo.
if (ENGINE === "chromium") {
  const dir = mkdtempSync(join(tmpdir(), "smp-"));
  copyFileSync(wav(1), join(dir, "Kick.wav"));
  await p.locator(".brw input[type=file]").setInputFiles(dir);
  await p.waitForTimeout(500);
  const roots = () => p.locator('.brw .pl[data-place^="root:"]').count();
  ok((await roots()) === 1, "map toegevoegd");
  ok((await p.locator(".brw .pl .pdel").count()) === 0, "geen kruisje bij de map");
  await p.locator('.brw .pl[data-place^="root:"]').click({ button: "right" });
  ok((await p.locator(".ctxmenu").getByText("Rescan").count()) === 1, "menu heeft Rescan");
  await p.locator(".ctxmenu").getByText("Remove from Browser").click();
  await p.waitForTimeout(300);
  ok((await roots()) === 0, "map weg uit de browser");
  const toast = p.locator(".toast", { hasText: "removed from Browser" });
  ok((await toast.count()) === 1, "melding met Undo");
  await toast.getByRole("button", { name: "Undo" }).click();
  await p.waitForTimeout(400);
  ok((await roots()) === 1, "Undo zet de map terug");
}

await done(ctx, errors);
