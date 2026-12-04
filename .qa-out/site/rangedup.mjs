// Ctrl+D, selecteren via een tijdselectie, wissen op een selectie, en de lusbalk (Ableton).
import { chromium } from "playwright";
const WAV = process.argv[2];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 860 } });
p.on("pageerror", (e) => console.log("FOUT", e.message));
const ok = (name, cond, extra = "") => console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`);
await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
// Een opname op het eerste spoor, en een drumspoor met een blok.
await p.locator(".lane.trk[data-track] .hd .nm").first().click();
await p.locator('input[type=file][accept*=".mid"]').first().setInputFiles(WAV);
await p.waitForTimeout(1500);
await p.locator(".lane.addrow").hover(); await p.locator(".addtrk").click(); await p.locator(".ctxmenu button", { hasText: "Mono track" }).click(); await p.waitForTimeout(400);
// Drums is een instrument (0.55.0): rechtsklik in de kop van het nieuwe spoor, Instrument..., Drums.
{ const hd = p.locator(".lane.trk[data-track] > .hd").last(); const bb = await hd.boundingBox(); await hd.dispatchEvent("contextmenu", { bubbles: true, clientX: bb.x + 40, clientY: bb.y + 10, button: 2 }); await p.locator(".ctxmenu button", { hasText: "Instrument" }).click(); await p.locator(".ctxmenu button", { hasText: /^Drums/ }).click(); await p.waitForTimeout(400); }
await p.getByRole("button", { name: /^Close$/ }).last().click({ timeout: 1500 }).catch(() => {});
await p.waitForTimeout(300);
const rg = () => p.locator(".clip.rg");
const dc = () => p.locator(".clip.dc");
const left = async (l) => Promise.all((await l.all()).map(async (x) => Math.round((await x.boundingBox()).x)));
console.log("regions", await rg().count(), await left(rg()), "blokken", await dc().count(), await left(dc()));
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const t0 = await tl.boundingBox();
const barW = 72;
const X = (bar) => t0.x + bar * barW;
const dlane = p.locator(".lane.trk[data-track]").filter({ has: p.locator(".clip.dc") }).first().locator("> .tl");
const d0 = await dlane.boundingBox();
// Sleep een selectie van maat 0 tot 2, van de opname omlaag naar het drumspoor.
await p.mouse.move(X(2), t0.y + t0.height / 2);
await p.mouse.down();
await p.mouse.move(X(1), t0.y + t0.height / 2, { steps: 4 });
await p.mouse.move(X(0), d0.y + d0.height - 6, { steps: 6 });
await p.mouse.up();
await p.waitForTimeout(300);
ok("twee sporen gekozen", (await p.locator(".lane.trk.sel").count()) === 2, String(await p.locator(".lane.trk.sel").count()));
ok("region en blok lichten op", (await p.locator(".clip.rg.selected").count()) === 1 && (await p.locator(".clip.dc.selected").count()) >= 1);
const selr = async () => { const s = await p.locator(".selr").boundingBox(); return s && [Math.round((s.x - t0.x) / barW * 100) / 100, Math.round(s.width / barW * 100) / 100]; };
console.log("selectie", await selr());
await p.keyboard.press("ControlOrMeta+d");
await p.waitForTimeout(700); // langer dan de 600 ms waarin wijzigingen tot één undo-stap samengaan
console.log("na Ctrl+D regions", await left(rg()), "blokken", await left(dc()));
ok("een region erbij op maat 2", (await left(rg())).some((x) => Math.abs(x - X(2)) < 2), String(await left(rg())));
ok("selectie schuift naar 2-4", JSON.stringify(await selr()) === "[2,2]", JSON.stringify(await selr()));
await p.keyboard.press("ControlOrMeta+d");
await p.waitForTimeout(700); // langer dan de 600 ms waarin wijzigingen tot één undo-stap samengaan
ok("nog eens: region op maat 4", (await left(rg())).some((x) => Math.abs(x - X(4)) < 2), String(await left(rg())));
await p.screenshot({ path: ".qa-out/site/rangedup.png", clip: { x: 0, y: 60, width: 1100, height: 500 } });
// Delete wist de selectie (4-6) op beide sporen.
await p.keyboard.press("Delete");
await p.waitForTimeout(700);
ok("Delete wist 4-6", !(await left(rg())).some((x) => Math.abs(x - X(4)) < 2), String(await left(rg())));
console.log("na Delete", await left(rg()), await left(dc()));
await p.keyboard.press("ControlOrMeta+z");
await p.waitForTimeout(400);
console.log("na undo", await left(rg()), await left(dc()));
ok("undo zet hem terug", (await left(rg())).some((x) => Math.abs(x - X(4)) < 2));
// Lus: Mod+L maakt van de selectie de lus.
await p.keyboard.press("ControlOrMeta+l");
await p.waitForTimeout(300);
const lb = p.locator(".loopbar");
const lbox = async () => { const s = await lb.boundingBox(); return s && [Math.round((s.x - t0.x) / barW * 100) / 100, Math.round(s.width / barW * 100) / 100]; };
ok("lus op 4-6, aan", (await lb.count()) === 1 && (await lb.getAttribute("class")).includes("on"), JSON.stringify(await lbox()));
// Midden slepen: een maat naar rechts.
let bb = await lb.boundingBox();
await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await p.mouse.down();
await p.mouse.move(bb.x + bb.width / 2 - barW, bb.y + bb.height / 2, { steps: 8 });
await p.mouse.up();
await p.waitForTimeout(200);
ok("verschoven naar 3-5, nog aan", JSON.stringify(await lbox()) === "[3,2]" && (await lb.getAttribute("class")).includes("on"), JSON.stringify(await lbox()));
// Rechterrand: een maat korter.
bb = await lb.boundingBox();
console.log("bovenop", await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e?.tagName + "|" + e?.className + "|" + e?.parentElement?.className + "|" + e?.textContent?.slice(0,10); }, [bb.x + bb.width - 2, bb.y + bb.height / 2]), bb);
await p.mouse.move(bb.x + bb.width - 2, bb.y + bb.height / 2);
await p.mouse.down();
await p.mouse.move(bb.x + bb.width - 2 - barW, bb.y + bb.height / 2, { steps: 8 });
await p.mouse.up();
await p.waitForTimeout(200);
ok("rechterrand: 3-4", JSON.stringify(await lbox()) === "[3,1]", JSON.stringify(await lbox()));
// Linkerrand een maat naar rechts, Esc halverwege breekt af.
bb = await lb.boundingBox();
await p.mouse.move(bb.x + 2, bb.y + bb.height / 2);
await p.mouse.down();
await p.mouse.move(bb.x + 2 - barW, bb.y + bb.height / 2, { steps: 6 });
await p.keyboard.press("Escape");
await p.mouse.up();
await p.waitForTimeout(200);
ok("Esc: terug op 3-4", JSON.stringify(await lbox()) === "[3,1]", JSON.stringify(await lbox()));
// Klik zet de lus uit.
bb = await lb.boundingBox();
await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
await p.waitForTimeout(200);
ok("klik: lus uit", !(await lb.getAttribute("class")).includes("on"));
await p.screenshot({ path: ".qa-out/site/rangeloop.png", clip: { x: 0, y: 60, width: 1100, height: 200 } });
// Losse region (zonder selectie): klik en Ctrl+D legt hem erachter.
await p.mouse.click(X(30), t0.y + 10);
// De laatste: de regions liggen aaneen, een kopie achter de eerste zou de tweede overschrijven.
await rg().last().click({ position: { x: 60, y: 42 } });
const n0 = await rg().count();
await p.keyboard.press("ControlOrMeta+d");
await p.waitForTimeout(400);
ok("losse region gedupliceerd", (await rg().count()) === n0 + 1, `${n0} -> ${await rg().count()} ${await left(rg())}`);
await b.close();
