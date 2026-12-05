// Elke handeling (bugjacht 4-12-2026): elk commando van de sneltoetsen, elk menu-item, en elk item in de
// rechtsklikmenu's van region, MIDI-blok, spoorkop, Play, Record en linialen. Per stuk: geen paginafout,
// en wat er openging (venster, menu, paneel met role=dialog) sluit met Esc. Wat later bijkomt doet
// vanzelf mee (de lijsten komen uit de app, via testHook.ts). APP=1: met de bevroren app (appInit).
// Geen geluid: afspelen, opnemen en tikken doen niet mee.
import { ENGINE, appInit, done, importWav, newProject, ok, open } from "./lib.mjs";

// In WebKit standaard met de bevroren app (zoals het venster van de Mac-app), in Chromium zonder.
const APP = process.env.APP ? process.env.APP === "1" : ENGINE === "webkit";
// Gemeld en nog niet gerepareerd: getoond, maar laat de test niet falen. Haal een regel weg zodra hij klopt.
const KNOWN = [
];

const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript(() => localStorage.setItem("ohmydaw-test", "1"));
const { url } = await newProject(p);
if (APP) {
  await ctx.addInitScript(appInit);
  await p.goto(url, { waitUntil: "networkidle" });
  await p.waitForTimeout(2000);
}
await importWav(p);

const T = () => p.evaluate(() => !!window.__ohmydawTest);
ok(await T(), "testhaak aanwezig");

// Een tweede spoor met een MIDI-blok met noten (voor piano roll, MIDI-effecten, expression maps).
async function midiSetup() {
  // In Edit (na de commando's kan het venster op Mix staan).
  await p.evaluate(() => window.__ohmydawTest.cmd("showEdit"));
  if ((await p.locator(".lane.trk[data-track]:not(.special)").count()) < 2) await p.evaluate(() => window.__ohmydawTest.cmd("newMono"));
  await p.waitForTimeout(800);
  // Het tweede gewone spoor op id (automationbanen hebben ook .tl).
  const ids = await p.evaluate(() => [...new Set([...document.querySelectorAll(".lane.trk[data-track]:not(.special)")].map((e) => e.getAttribute("data-track")))]);
  const lane2 = p.locator(`.lane.trk[data-track="${ids[1]}"] > .tl`).first();
  const l2 = await lane2.boundingBox();
  if (!l2) return;
  await p.mouse.dblclick(l2.x + 30, l2.y + l2.height / 2);
  await p.waitForTimeout(800);
  const gb = await p.locator(".prbody").first().boundingBox().catch(() => null);
  if (gb) for (const [dx, dy] of [[60, 80], [140, 100], [220, 60]]) await p.mouse.click(gb.x + dx, gb.y + dy);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
}
await midiSetup();

const SHOWN = ".ctxmenu, .rack, .drop, .selmenu, .colorpick, .win-overlay, .win, .xwin, .fxwin, .askover, [role=dialog]";
const shown = () => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().height > 0 && !e.closest(".prbody")).map((e) => e.className.toString().split(" ")[0] || e.getAttribute("role")), SHOWN);
// Wat er al vast staat (een zijpaneel met role=dialog) hoort niet bij een handeling.
const baseline = new Set(await shown());

let where = "";
const problems = [];
p.on("pageerror", (e) => problems.push(`[${where}] paginafout: ${e.message}`));

async function closeAll() {
  // Zwevende vensters (effecten, Modulators, Session view) sluiten zoals in elke DAW met hun ×, niet
  // per se met Esc. Modale vensters (overlay, vragen) moeten wel met Esc dicht: die worden hieronder gemeten.
  for (const x of await p.locator(".fxwin [aria-label=Close], .modwin [aria-label=Close], .sesswin [aria-label=Close]").all()) await x.click({ timeout: 1000 }).catch((e) => problems.push(`[${where}] ×-knop niet te klikken: ${e.message.split("\n")[0]}`));
  for (let i = 0; i < 4; i++) {
    const now = (await shown()).filter((x) => !baseline.has(x));
    if (!now.length) return true;
    await p.keyboard.press("Escape");
    await p.waitForTimeout(150);
  }
  const left = (await shown()).filter((x) => !baseline.has(x));
  if (left.length) {
    problems.push(`[${where}] sluit niet met Esc: ${left.join(",")}`);
    // Met de hand: een sluitknop, anders de pagina opnieuw (de volgende stap moet schoon beginnen).
    const x = p.locator("[aria-label=Close], .win button:has-text('×'), .fxwin button:has-text('×')").first();
    if (await x.count()) await x.click({ timeout: 1000 }).catch(() => {});
    if ((await shown()).filter((y) => !baseline.has(y)).length) {
      await p.reload({ waitUntil: "networkidle" });
      await p.waitForTimeout(2000);
    }
  }
  return false;
}

// 1. Elk commando. Niet: geluid, bestanden kiezen, nieuwe vensters, en wat de test zelf opruimt.
const SKIP_CMD = new Set(["play", "stop", "record", "loop", "tapTempo", "importAudio", "importVideo", "newEditWindow", "newMixWindow", "mapping", "hideTrack", "missingAudio", "click", "countIn", "musicalTyping"]);
const cmds = await p.evaluate(() => window.__ohmydawTest.commands());
let ran = 0;
for (const id of cmds) {
  if (SKIP_CMD.has(id)) continue;
  where = `commando ${id}`;
  await p.evaluate((id) => window.__ohmydawTest.cmd(id), id);
  await p.waitForTimeout(250);
  // Opende hij een venster, dan sluit hetzelfde commando het weer (tweede klik), of anders Esc.
  const opened = (await shown()).filter((x) => !baseline.has(x));
  if (opened.length) {
    await p.evaluate((id) => window.__ohmydawTest.cmd(id), id);
    await p.waitForTimeout(250);
    const still = (await shown()).filter((x) => opened.includes(x));
    if (still.length) await closeAll();
  }
  ran++;
}
// Musical typing aan en uit (vangt toetsen, dus meteen weer uit).
where = "commando musicalTyping";
await p.evaluate(() => window.__ohmydawTest.cmd("musicalTyping"));
await p.waitForTimeout(250);
await p.evaluate(() => window.__ohmydawTest.cmd("musicalTyping"));
await closeAll();
ok(ran > 60, `commando's uitgevoerd: ${ran}`);

// Na de commando's: schone stand (undo kan regions en sporen hebben veranderd).
await p.evaluate(() => localStorage.removeItem("ohmydaw-layout"));
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2500);
await midiSetup();
ok((await p.locator(".clip.mc").count()) > 0, "MIDI-blok voor de menuronde");
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
// Automationbanen die een commando openzette dicht, zodat de rechtsklik op een spoorkop de kop raakt.
if (await p.locator(".lane.autolane").count()) await p.evaluate(() => window.__ohmydawTest.cmd("showAutomation"));
await p.waitForTimeout(300);
const base2 = await shown();
baseline.clear();
base2.forEach((x) => baseline.add(x));

// 2. Elk item in de rechtsklikmenu's. Na elk item Esc en undo, zodat het volgende item hetzelfde ziet.
const SKIP_ITEM = /^(delete|remove|clean up|import|export as|show in|locate|search a folder|new edit window|new mix window|.*own window)/i;
const spots = [
  ["region", async () => { const b = await p.locator(".lane.trk[data-track]:not(.special):has(.clip.rg) > .tl").first().boundingBox(); return { x: b.x + 40, y: b.y + b.height - 8 }; }],
  ["MIDI-blok", async () => { const c = p.locator(".clip.mc").first(); const b = await c.boundingBox(); return b && { x: b.x + b.width / 2, y: b.y + b.height - 8 }; }],
  ["spoorkop", async () => { const b = await p.locator(".lane.trk[data-track]:not(.special) > .hd").first().boundingBox(); return { x: b.x + b.width - 40, y: b.y + b.height - 6 }; }],
  ["instrument", async () => { await p.locator(".lane.trk[data-track] .instbtn").first().scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {}); const b = await p.locator(".lane.trk[data-track] .instbtn").first().boundingBox(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }],
  ["Play", async () => { const b = await p.locator(".b.play").first().boundingBox(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }],
  ["Record", async () => { const b = await p.locator(".b.rec").first().boundingBox(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }],
  ["liniaal", async () => { const b = await p.locator(".rulers:not(.bottom) .lane.ruler.first > .tl").first().boundingBox(); return b && { x: b.x + 200, y: b.y + b.height / 2 }; }],
];
/** Wat een plek nodig heeft, terug als een vorige stap het weghaalde (undo na een item zonder eigen stap). */
async function ready(name) {
  if (name === "region" && !(await p.locator(".lane.trk[data-track]:not(.special) .clip.rg").count())) await importWav(p);
  if ((name === "MIDI-blok" || name === "instrument") && !(await p.locator(".clip.mc").count())) await midiSetup();
}
let clicked = 0;
for (const [name, at] of spots) {
  await ready(name);
  const pos = await at().catch(() => null);
  if (!pos) {
    problems.push(`[${name}] niet gevonden`);
    continue;
  }
  where = `rechtsklik ${name}`;
  await p.mouse.click(pos.x, pos.y, { button: "right" });
  await p.waitForTimeout(300);
  const labels = await p.locator(".ctxmenu button:visible").allInnerTexts();
  if (!labels.length) problems.push(`[${where}] geeft geen menu`);
  console.log(`${name}: ${labels.length} items`, process.env.VERBOSE ? JSON.stringify(labels.map((l) => l.replace(/\s+/g, " ").trim())) : "");
  await p.keyboard.press("Escape");
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i].replace(/\s+/g, " ").trim();
    if (!label || SKIP_ITEM.test(label)) continue;
    where = `${name} > ${label}`;
    await ready(name);
    const pos2 = await at().catch(() => null);
    if (!pos2) break;
    await p.mouse.click(pos2.x, pos2.y, { button: "right" });
    await p.waitForTimeout(200);
    const it = p.locator(".ctxmenu button:visible").nth(i);
    if (!(await it.count()) || (await it.isDisabled().catch(() => true))) {
      await p.keyboard.press("Escape");
      continue;
    }
    await it.click({ timeout: 1500 }).catch((e) => problems.push(`[${where}] klik lukt niet: ${e.message.split("\n")[0]}`));
    await p.waitForTimeout(350);
    await closeAll();
    await p.evaluate(() => window.__ohmydawTest.cmd("undo"));
    await p.waitForTimeout(150);
    clicked++;
  }
}
ok(clicked > 40, `menu-items aangeklikt: ${clicked}`);

for (const x of [...new Set(problems)]) {
  if (KNOWN.some((r) => r.test(x))) console.log("BEKEND", x);
  else ok(false, x);
}
await done(ctx, errors);
