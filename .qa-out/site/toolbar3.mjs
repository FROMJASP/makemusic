// Gereedschapsbalk ronde 3 (3-12-2026): Count In "1234" en Pre-roll (sinds 4-12 één knop), Low Latency en stemapparaat in de balk;
// knoppen boven de spoorkoppen aanpasbaar (Automation erbij, rechtsklik Customize toolbar);
// het instrument bovenaan de kanaalstrook (Mix, inspector, los Mix-venster); nieuwe namen.
// Met een nagebootste motor (Pre-roll en LL bestaan alleen in de app).
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const out = process.argv[3] ?? "/tmp";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1500, height: 900 } });
await ctx.addInitScript(() => {
  const SR = 48000;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd) => {
      const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info;
        case "engine_missing_samples": return [];
        case "engine_status_bin": throw new Error("command not found");
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 0, inputLatencyMs: 0, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        default: return null;
      }
    },
  };
});
const p = await ctx.newPage();
let fails = 0;
p.on("pageerror", (e) => { fails++; console.log("FOUT pagina", e.message); });
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FOUT", m); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("ohmydaw-workspace"); });
await p.reload({ waitUntil: "networkidle" });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);

// ---- 1. De balk
// Count In en Pre-roll zijn één knop (4-12-2026): klik zet het laatst gekozene aan/uit, het pijltje opent het menu.
const ci = p.locator(".tools .cisplit .cibtn");
const chev = p.locator(".tools .cisplit .cichev");
ok((await p.locator(".tools .prbtn").count()) === 0, "geen losse Pre-roll-knop meer");
ok((await ci.textContent())?.includes("1234"), `Count In toont 1234 (${await ci.textContent()})`);
await ci.click();
await p.waitForTimeout(200);
ok((await ci.getAttribute("class")).includes("on") && /×\d/.test(await ci.textContent()), `Count In aan met maten (${await ci.textContent()})`);
await chev.click();
await p.waitForTimeout(200);
const both = await p.locator(".ctxmenu").textContent();
ok(/Count In/.test(both) && /Pre-roll/.test(both), "het menu heeft Count In en Pre-roll");
await p.locator(".ctxmenu button", { hasText: /^3 s$/ }).first().click().catch(() => ok(false, "lengte 3 s in het menu"));
await p.waitForTimeout(200);
ok(/PRE/.test(await ci.textContent()) && /3s/.test(await ci.textContent()) && !/×/.test(await ci.textContent()), `Pre-roll 3 s, Count In uit (${await ci.textContent()})`);
await chev.click();
await p.waitForTimeout(200);
ok((await p.locator(".ctxmenu").count()) === 0, "tweede klik op het pijltje sluit het menu");
await ci.click();
await p.waitForTimeout(200);
ok(!(await ci.getAttribute("class")).includes(" on") && /PRE/.test(await ci.textContent()), `klik zet Pre-roll uit, de knop blijft PRE (${await ci.textContent()})`);
await ci.click();
await p.waitForTimeout(200);
ok((await ci.getAttribute("class")).includes("on") && /3s/.test(await ci.textContent()), `klik zet Pre-roll weer aan met 3 s (${await ci.textContent()})`);
await ci.click({ button: "right" });
await p.waitForTimeout(200);
await p.locator(".ctxmenu button", { hasText: /^2 bars$/ }).first().click().catch(() => ok(false, "2 bars in het menu"));
await p.waitForTimeout(200);
ok(/1234/.test(await ci.textContent()) && /×2/.test(await ci.textContent()), `rechtsklik, 2 bars: Count In aan, Pre-roll uit (${await ci.textContent()})`);
await p.keyboard.press("Escape");
await ci.click();
const ll = p.locator(".tools .llbtn");
ok((await ll.count()) === 1 && (await ll.locator("svg").count()) === 1 && !(await ll.textContent()).trim(), "Low Latency als icoon in de balk");
await ll.click();
await p.waitForTimeout(400);
ok((await ll.getAttribute("class")).includes("on"), "LL aan");
ok((await p.locator(".tools .lltag").count()) === 0, "geen oranje LL-label naast de knop");
await ll.click();
const tuner = p.locator(".tools .tunerbtn");
await tuner.click();
await p.waitForTimeout(500);
ok((await p.locator(".win").filter({ hasText: /Tuner/ }).count()) >= 1, "stemapparaat opent");
ok((await tuner.getAttribute("class")).includes("on"), "knop licht op zolang het open is");
{ const bb = await tuner.boundingBox(); await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); }
await p.waitForTimeout(400);
ok((await p.locator(".win").filter({ hasText: /Tuner/ }).count()) === 0, "tweede klik sluit het");
ok(!(await tuner.getAttribute("class")).includes(" on"), "knop weer uit");
await p.screenshot({ path: `${out}/toolbar3-balk.png`, clip: { x: 0, y: 30, width: 1500, height: 60 } });

// ---- 5. Knoppen boven de spoorkoppen
const hd = p.locator(".hdtools").first();
ok((await hd.locator("button").count()) === 3, `drie knoppen boven de spoorkoppen (${await hd.locator("button").count()})`);
await hd.locator(".autotog").click();
await p.waitForTimeout(400);
const lanes = await p.locator(".lane.auto, .autolane, [class*=autolane]").count();
ok(lanes >= 1, `Automation opent banen (${lanes})`);
ok((await hd.locator(".autotog").getAttribute("class")).includes("on"), "Automation licht op");
await hd.locator(".autotog").click();
await p.waitForTimeout(300);
ok((await p.locator(".lane.auto, .autolane, [class*=autolane]").count()) === 0, "tweede klik sluit ze");
await hd.click({ button: "right", position: { x: 4, y: 4 } });
await p.waitForTimeout(200);
await p.locator(".ctxmenu button", { hasText: /Customize toolbar/ }).click();
await p.waitForTimeout(400);
ok((await p.locator(".tbc-hd .thc-p").count()) === 3, "customizer toont het balkje boven de spoorkoppen");
await p.screenshot({ path: `${out}/toolbar3-custom.png` });
await p.locator(".tbc-hd .thc-p").nth(2).click();
await p.waitForTimeout(300);
ok((await p.locator(".hdtools").first().locator(".autotog").count()) === 0, "Automation uitgezet in de customizer");
await p.locator(".tbc-hd .thc-p").nth(2).click();
await p.locator(".thc.tbc .x").click();

// ---- 3. Save current setup as workspace
await p.locator("button.m:has-text('View')").click();
await p.waitForTimeout(200);
ok((await p.locator(".viewdrop button", { hasText: /Save current setup as workspace/ }).count()) === 1, "View: Save current setup as workspace…");
await p.locator(".viewdrop button", { hasText: /Save current setup as workspace/ }).click();
await p.waitForTimeout(300);
const askTxt = await p.locator(".ask, [role=dialog]").last().textContent();
ok(/switch back/i.test(askTxt ?? ""), `naamvenster heeft één regel uitleg`);
await p.keyboard.press("Escape");

// ---- 2. Record on the selected track
await p.locator(".tools .b.rec").click({ button: "right" });
await p.waitForTimeout(200);
ok((await p.locator(".ctxmenu button", { hasText: /Record on the selected track/ }).count()) === 1, "Record-menu: Record on the selected track");
await p.keyboard.press("Escape");

// Voice-over: geen count in, geen Hide en Automation boven de koppen
await p.locator("button.m:has-text('View')").click();
await p.locator(".viewdrop .wsrow", { hasText: "Voice-over" }).click();
await p.waitForTimeout(600);
ok((await p.locator(".tools .cisplit").count()) === 0, "Voice-over: geen Count In / Pre-roll");
ok((await p.locator(".hdtools").first().locator(".hidtog, .autotog").count()) === 0, "Voice-over: geen Hide en Automation");
ok((await p.locator(".lane.masterlane").count()) === 0, "Voice-over: geen masterbaan");
ok((await p.locator(".tools .tloud").count()) === 0, "geen luidheidsmeter in de balk");
await p.locator("button.m:has-text('View')").click();
await p.locator(".viewdrop .wsrow", { hasText: "Default" }).click();
await p.waitForTimeout(600);
ok((await p.locator(".lane.masterlane").count()) === 1, "Default: masterbaan terug");

// ---- 4. Instrument bovenaan de strook
const lane0 = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
await p.mouse.dblclick(lane0.x + 10, lane0.y + lane0.height - 8);
await p.waitForTimeout(700);
await p.keyboard.press("Escape");
await p.locator(".views .b", { hasText: /^Mix$/ }).click();
await p.waitForTimeout(600);
const slot = p.locator(".mixer .sec.inst .instslot");
ok((await slot.count()) === 1, "Mix: instrument bovenaan de strook");
ok((await p.locator(".mixer .labels .sec.inst").count()) === 1, "kopje Instrument links");
await p.screenshot({ path: `${out}/toolbar3-mix.png` });
await slot.click({ button: "right" });
await p.waitForTimeout(300);
const instItems = await p.locator(".ctxmenu button").allTextContents();
ok(instItems.some((t) => /Bass/i.test(t)), `rechtsklik kiest een ander instrument (${instItems.length} regels)`);
await p.locator(".ctxmenu button", { hasText: /Bass/ }).first().click();
await p.waitForTimeout(400);
ok(/Bass/i.test(await slot.textContent()), `instrument gewisseld (${await slot.textContent()})`);
await p.locator(".views .b", { hasText: /^Edit$/ }).click();
await p.waitForTimeout(400);
await p.keyboard.press("i");
await p.waitForTimeout(500);
ok((await p.locator(".inspector .sec.inst .instslot").count()) === 1, "inspector: instrument bovenaan");

// Los Mix-venster: in de browser (zonder nagebootste app) is dat een popup.
const ctx2 = await b.newContext({ viewport: { width: 1500, height: 900 } });
const q = await ctx2.newPage();
q.on("pageerror", (e) => { fails++; console.log("FOUT hoofd2", e.message); });
await q.goto(`${base}/studio`, { waitUntil: "networkidle" });
await q.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await q.getByRole("button", { name: /create/i }).first().click();
await q.waitForURL(/studio\/(local|project)/);
await q.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await q.waitForTimeout(1500);
const l2 = await q.locator(".lane.trk[data-track] > .tl").first().boundingBox();
await q.mouse.dblclick(l2.x + 10, l2.y + l2.height - 8);
await q.waitForTimeout(700);
await q.keyboard.press("Escape");
await q.locator("button.m:has-text('View')").click();
const [pop] = await Promise.all([ctx2.waitForEvent("page"), q.locator(".viewdrop button", { hasText: /own window/i }).click()]);
pop.on("pageerror", (e) => { fails++; console.log("FOUT los", e.message); });
await pop.waitForSelector(".mixer .strip", { timeout: 15000 });
await pop.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await pop.waitForTimeout(800);
const pslot = pop.locator(".mixer .sec.inst .instslot");
ok((await pslot.count()) === 1, "los Mix-venster: instrument bovenaan");
await pslot.click({ button: "right" });
await pop.waitForSelector(".ctxmenu", { timeout: 3000 }).catch(() => {});
await pop.locator(".ctxmenu button", { hasText: /Keys/ }).first().click().catch(() => ok(false, "Keys in het menu van het losse venster"));
await pop.waitForTimeout(800);
ok(/Keys/i.test(await pslot.textContent()), `los venster: instrument gewisseld (${await pslot.textContent()})`);
await pop.screenshot({ path: `${out}/toolbar3-remote.png` });
await b.close();
console.log(fails ? `${fails} FOUT` : "alles goed");
