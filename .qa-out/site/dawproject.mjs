// DAWproject (3-12-2026): een .dawproject importeren op Projects (zonder account: browseropslag),
// de studio openen, en via het titelmenu weer exporteren. De export wordt daarna in Node
// nagelezen (dawproject-check.ts): zelfde sporen, regions, noten en automation.
// node .qa-out/site/dawproject.mjs   (het bestand komt uit de rondgang van scripts/verify-dawproject.ts)
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
const BASE = process.env.BASE || "http://localhost:4027";
const OUT = new URL(".", import.meta.url).pathname;
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FOUT", m); };
const errs = [];
const ctx = await b.newContext({ viewport: { width: 1400, height: 860 }, acceptDownloads: true });
const p = await ctx.newPage();
p.on("pageerror", (e) => errs.push(e.message));
execFileSync("npx", ["tsx", "scripts/verify-dawproject.ts"], { env: { ...process.env, DAWP_OUT: OUT + "dawproject-rondgang.dawproject" } });
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });

// 1. Importeren via de knop (in de browser een bestandskiezer).
const chooser = p.waitForEvent("filechooser");
await p.locator(".pj-head button", { hasText: "Import" }).click();
await (await chooser).setFiles(OUT + "dawproject-rondgang.dawproject");
await p.waitForSelector(".ask", { timeout: 20000 });
const msg = await p.locator(".ask p").innerText();
const head = await p.locator(".ask .askt").innerText();
ok(head === "Imported from OhMyDAW 0.70.0", `titel: ${head}`);
ok(msg.startsWith("5 tracks: Band, Gitaar, Zang, Galm, Keys."), `samenvatting: ${msg}`);
await p.screenshot({ path: OUT + "dawproject-summary.png" });
await p.locator(".ask button", { hasText: "Open" }).click();
await p.waitForURL(/\/studio\/local/, { timeout: 15000 });
await p.waitForSelector(".lane.trk[data-track]");
await p.waitForTimeout(1500);
const names = await p.locator(".tlist .nm, .lane.trk .hd .nm").allInnerTexts().catch(() => []);
ok(["Band", "Gitaar", "Zang", "Galm", "Keys"].every((n) => names.includes(n)), `sporen in de studio: ${[...new Set(names)].join(", ")}`);
const title = await p.locator(".ttl").innerText();
ok(title === "Rondgang & co", `projecttitel: ${title}`);
await p.screenshot({ path: OUT + "dawproject-studio.png" });

// 2. Exporteren via het titelmenu.
await p.locator(".ttl").click();
const dl = p.waitForEvent("download");
await p.locator(".ctxmenu button, .ctxmenu [role=menuitem], .ctxmenu div", { hasText: "Export as DAWproject" }).first().click();
const file = await dl;
const to = OUT + "dawproject-export.dawproject";
await file.saveAs(to);
ok(file.suggestedFilename() === "Rondgang & co.dawproject", `bestand: ${file.suggestedFilename()}`);
await p.waitForTimeout(500);
const toast = await p.locator(".toasts").innerText().catch(() => "");
ok(/Exported/.test(toast), `melding: ${toast.replace(/\s+/g, " ")}`);

// 3. Nalezen in Node.
const out = execFileSync("npx", ["tsx", OUT + "dawproject-check.ts", to], { encoding: "utf8" });
console.log(out.trim());
ok(/^CHECK OK/m.test(out), "export van de studio leest terug");

ok(!errs.length, `geen fouten op de pagina ${errs.join(" | ")}`);
await b.close();
console.log(fails ? `${fails} fout(en)` : "alles goed");
process.exit(fails ? 1 : 0);
