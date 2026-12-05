// Eén Mix-venster (5-12-2026, Jasper: "Mix in own window" en "New Mix window" deden hetzelfde). Het eerste
// nieuwe Mix-venster haalt de Mix uit het hoofdvenster (dat wordt Edit), de knop Mix brengt dan dat venster
// naar voren in plaats van te wisselen, en nergens staat nog "Mix in own window".
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
let fails = 0;
const ok = (c, m) => (console.log(c ? "OK  " : "FOUT", m), c || fails++);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1400, height: 860 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => ok(false, `paginafout hoofd: ${e.message}`));
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
const nw = p.getByRole("button", { name: /new project/i }).first();
if (await nw.count()) await nw.click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file|project)/);
await p.waitForTimeout(1500);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });

const views = p.locator(".views.seg").first();
const mixBtn = views.locator("button", { hasText: /^Mix/ });
await mixBtn.click();
await p.waitForTimeout(400);
ok((await p.locator(".mixwin, .mixer").count()) > 0 || (await mixBtn.getAttribute("class")).includes("on"), "hoofdvenster staat op Mix");
await views.click({ button: "right" });
const menu = await p.locator(".ctxmenu").textContent();
ok(!/own window/i.test(menu), `geen "Mix in own window" in het menu (${menu})`);
ok((menu.match(/New Mix window/g) ?? []).length === 1, "New Mix window staat er één keer");
const [w] = await Promise.all([ctx.waitForEvent("page"), p.locator(".ctxmenu button", { hasText: "New Mix window" }).first().click()]);
w.on("pageerror", (e) => ok(false, `paginafout Mix: ${e.message}`));
await w.waitForTimeout(3000);
ok(/win=mix-/.test(w.url()), `een volgvenster mix-n (${new URL(w.url()).search})`);
ok((await views.locator("button", { hasText: /^Edit$/ }).getAttribute("class")).includes("on"), "het hoofdvenster wisselde naar Edit");
await p.waitForTimeout(1500);
ok((await mixBtn.getAttribute("class")).includes("away"), "de knop Mix toont dat de Mix los staat");
await mixBtn.click();
await p.waitForTimeout(400);
ok((await views.locator("button", { hasText: /^Edit$/ }).getAttribute("class")).includes("on"), "klik op Mix wisselt het hoofdvenster niet (brengt het venster naar voren)");
const viewMenu = await p.evaluate(() => [...document.querySelectorAll("button")].map((x) => x.textContent).filter((t) => /own window/i.test(t ?? "")));
ok(viewMenu.length === 0, "nergens een knop 'own window'");
await b.close();
console.log(fails ? `${fails} FOUT` : "alles goed");
process.exit(fails ? 1 : 0);
