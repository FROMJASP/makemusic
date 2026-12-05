// Meer vensters (docs/vensters.md): een extra Edit-venster naast het hoofdvenster.
// Bewerken in het ene verschijnt in het andere, undo over de vensters heen, eigen zoom,
// gedeelde demp, playhead en meters lopen mee, en sluiten van het hoofdvenster sluit de rest.
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
let fails = 0;
const ok = (c, m) => (console.log(c ? "OK  " : "FOUT", m), c || fails++);
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 860 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT hoofd", e.message));
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
const nw = p.getByRole("button", { name: /new project/i }).first();
if (await nw.count()) await nw.click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.waitForTimeout(1500);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });

// Geen knop in de balk meer (5-12-2026): rechtsklik op Edit|Mix, of het menu en het commando.
ok((await p.locator("button.newwin").count()) === 0, "geen knop voor een nieuw venster in de balk");
await p.locator(".views.seg").first().click({ button: "right" });
const [w] = await Promise.all([ctx.waitForEvent("page"), p.locator(".ctxmenu button", { hasText: "New Edit window" }).first().click()]);
w.on("pageerror", (e) => console.log("FOUT extra", e.message));
await w.waitForSelector(".lane.trk", { timeout: 20000 });
await w.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await w.waitForTimeout(800);
ok(/\/studio\/window\?/.test(w.url()), `extra venster op ${new URL(w.url()).pathname}`);
// Alles wat het hoofdvenster stuurt meelezen (playhead en meters).
await w.evaluate(() => {
  window.__pos = [];
  new BroadcastChannel("ohmydaw-win").onmessage = (e) => e.data?.t === "pos" && window.__pos.push(e.data);
});

const tracks = (pg) => pg.locator(".lane.trk:not(.special)").count();
const n0 = await tracks(p);
ok((await tracks(w)) === n0, `zelfde sporen (${n0})`);

// Bewerken in het extra venster: een spoor erbij.
await w.locator(".tl").first().click({ position: { x: 300, y: 10 } }).catch(() => {});
await w.keyboard.press("ControlOrMeta+Shift+N");
await p.waitForTimeout(600);
ok((await tracks(w)) === n0 + 1 && (await tracks(p)) === n0 + 1, `spoor erbij vanuit het extra venster: ${await tracks(w)} / ${await tracks(p)}`);
// Undo in het hoofdvenster haalt hem in beide weg.
await p.locator(".tl").first().click({ position: { x: 300, y: 10 } }).catch(() => {});
await p.keyboard.press("ControlOrMeta+Z");
await p.waitForTimeout(600);
ok((await tracks(w)) === n0 && (await tracks(p)) === n0, `undo in het hoofdvenster: ${await tracks(w)} / ${await tracks(p)}`);
// Nog een keer, en undo in het extra venster.
await w.keyboard.press("ControlOrMeta+Shift+N");
await p.waitForTimeout(600);
await w.keyboard.press("ControlOrMeta+Z");
await p.waitForTimeout(600);
ok((await tracks(w)) === n0 && (await tracks(p)) === n0, `undo in het extra venster: ${await tracks(w)} / ${await tracks(p)}`);
await w.keyboard.press("ControlOrMeta+Shift+Z");
await p.waitForTimeout(600);
ok((await tracks(w)) === n0 + 1 && (await tracks(p)) === n0 + 1, `redo in het extra venster: ${await tracks(w)} / ${await tracks(p)}`);

// Eigen zoom.
const width = (pg) => pg.evaluate(() => document.querySelector(".tl")?.scrollWidth ?? 0);
const [pw0, ww0] = [await width(p), await width(w)];
for (let i = 0; i < 3; i++) await w.keyboard.press("ControlOrMeta+]");
await w.waitForTimeout(700);
const [pw1, ww1] = [await width(p), await width(w)];
ok(ww1 > ww0 && pw1 === pw0, `zoom alleen in het extra venster (${ww0} -> ${ww1}, hoofd ${pw0} -> ${pw1})`);

// Demp is gedeeld: Shift+M in het extra venster.
const muted = (pg) => pg.evaluate(() => JSON.stringify([...document.querySelectorAll(".lane.trk:not(.special) .on")].map((e) => e.textContent?.trim()).filter((t) => t === "M")));
await w.keyboard.press("Shift+M");
await p.waitForTimeout(600);
ok((await muted(p)).includes("M") && (await muted(w)).includes("M"), `demp gedeeld (${await muted(p)} / ${await muted(w)})`);
await w.keyboard.press("Shift+M");

// Afspelen vanuit het extra venster: het hoofdvenster speelt, de playhead en meters lopen mee.
await w.keyboard.press("Space");
await p.waitForTimeout(2500);
const pos = await w.evaluate(() => window.__pos);
const at = pos.map((x) => x.at);
const peak = Math.max(0, ...pos.flatMap((x) => Object.values(x.m).flat()));
ok(pos.length > 30 && at[at.length - 1] > at[0], `playhead loopt mee (${pos.length} berichten, maat ${at[0]?.toFixed(2)} -> ${at[at.length - 1]?.toFixed(2)})`);
ok(peak > 0, `meters lopen (hoogste ${peak})`);
const head = await w.evaluate(() => document.querySelector(".playhead")?.style.transform ?? "");
ok(/translateX\((?!0px)/.test(head), `playhead getekend in het extra venster (${head})`);
await w.keyboard.press("Space");
await p.waitForTimeout(500);
ok(!(await p.locator("button.play.on").count()), "stop vanuit het extra venster");

// Een tweede extra venster (Mix).
await p.locator(".views").first().click({ button: "right" });
const [m] = await Promise.all([ctx.waitForEvent("page"), p.locator(".ctxmenu button", { hasText: /New Mix window/ }).click()]);
await m.waitForSelector(".mixer .strip", { timeout: 20000 });
ok((await m.locator(".mixer .strip").count()) >= n0 + 1, `nieuw Mix-venster met ${await m.locator(".mixer .strip").count()} stroken`);

// Sluiten van een extra venster laat de rest staan; het hoofdvenster sluit alles.
await m.close();
await p.waitForTimeout(500);
ok(!w.isClosed(), "extra venster blijft als een ander dicht gaat");
await p.close({ runBeforeUnload: true });
await new Promise((r) => setTimeout(r, 1500));
ok(w.isClosed(), "hoofdvenster dicht: extra venster ook");
await b.close();
console.log(fails ? `${fails} FOUT` : "alles goed");
process.exit(fails ? 1 : 0);
