// Stemapparaat en Remote in de gereedschapsbalk (0.216.0 en 0.218.0), in de bevroren app (WKWebView-achtig).
// Het blok luistert zonder iets te openen (de motor geeft een A van 440 Hz), het venster zweeft en is niet modaal.
// Remote: klik zet hem aan en toont de code onder de knop, Esc sluit en zet koppelen dicht, rechtsklik zet uit.
import { appInit, done, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1440, height: 860 });
const { url } = await newProject(p);
await ctx.addInitScript(appInit);
await p.goto(url, { waitUntil: "networkidle" });
await p.waitForTimeout(2000);

const block = p.locator(".tools .tnblock");
ok((await block.count()) === 1, "stemapparaat in de balk");
await p.waitForFunction(() => document.querySelector(".tnblock .tn-l")?.textContent === "A", null, { timeout: 6000 }).catch(() => {});
const note = (await block.locator(".tn-note").innerText()).replace(/\s+/g, "");
ok(note === "A4", "het blok hoort A4 zonder te openen", note);
await p.waitForFunction(() => document.querySelector(".tnblock")?.classList.contains("intune"), null, { timeout: 4000 }).catch(() => {});
ok(await block.evaluate((e) => e.classList.contains("intune")), "440 Hz is gestemd", await block.getAttribute("data-cents"));
await block.click();
await p.waitForTimeout(500);
ok((await p.locator(".tunwin").count()) === 1 && (await p.locator(".win-overlay").count()) === 0, "klik: zwevend venster, geen overlay");
ok(/440\.\d\d Hz/.test(await p.locator(".tunwin").innerText()), "het venster toont 440 Hz");
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
ok((await p.locator(".tunwin").count()) === 0, "Esc sluit het venster");

const rb = p.locator(".tools .rmbtn");
ok((await rb.count()) === 1, "Remote-knop in de balk");
await rb.click();
await p.waitForSelector(".rmpop .rm-code", { timeout: 4000 }).catch(() => {});
ok(await p.evaluate(() => window.__remote.running), "klik zet Remote aan");
ok((await p.locator(".rmpop .rm-code").textContent().catch(() => "")) === "482 913", "zes cijfers onder de knop");
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
ok((await p.locator(".rmpop").count()) === 0 && !(await p.evaluate(() => window.__remote.open)), "Esc sluit en zet koppelen dicht");
await rb.click({ button: "right" });
await p.waitForTimeout(300);
await p.locator(".ctxmenu").getByText("Turn off").click();
await p.waitForTimeout(300);
ok(!(await p.evaluate(() => window.__remote.running)), "rechtsklik > Turn off: geen server meer");
await done(ctx, errors);
