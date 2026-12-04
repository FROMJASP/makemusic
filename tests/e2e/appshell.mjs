// De studio in een nagebootste app met een bevroren __TAURI_INTERNALS__ (zoals Tauri het in het venster
// zet). In 0.102.0 tot 0.140.0 wees hangWatch invoke opnieuw toe; in WKWebView gooide dat, en elk scherm
// liep vast met "This screen hit a snag" (gevonden bij Jasper, 0.142.0). Projects, een project, Mix en
// Setup > Audio moeten openen zonder foutscherm en zonder paginafout.
import { BASE, appInit, done, newProject, ok, open, snag } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1500, height: 900 });
// Eerst een project maken zonder app (een lokaal project), dan alles met de app erbij.
const { url } = await newProject(p);
await ctx.addInitScript(appInit);

await p.goto(`${BASE}/studio/`, { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
ok(!(await snag(p)), "Projects opent in de app");
ok(await p.evaluate(() => Object.isFrozen(window.__TAURI_INTERNALS__)), "de nagebootste app is bevroren zoals in WKWebView");

await p.goto(url, { waitUntil: "networkidle" });
await p.waitForTimeout(2500);
ok(!(await snag(p)) && (await p.locator(".lane.trk[data-track]").count()) > 0, "een project opent in de app");

await p.locator(".views button", { hasText: /^Mix$/ }).first().click().catch(() => {});
await p.waitForTimeout(1000);
ok(!(await snag(p)) && (await p.locator(".strip").count()) > 0, "Mix opent in de app");

await p.locator(".appbar button.m", { hasText: "Setup" }).first().click().catch(() => {});
await p.waitForTimeout(200);
await p.getByRole("button", { name: /^Audio/ }).first().click().catch(() => {});
await p.waitForTimeout(1500);
ok(!(await snag(p)), "Setup > Audio opent in de app");

await done(ctx, errors);
