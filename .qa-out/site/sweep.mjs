// Rooktest over de hele studio (bugjacht 4-12-2026): elk item in de menubalk, in Edit en in Mix,
// rechtsklik op elk soort onderdeel (moet een menu geven, tweede rechtsklik sluit het), Esc sluit
// elk venster, en geen enkele paginafout of console-fout. Ook in WebKit (zoals het venster van de Mac-app).
// `ENGINE=webkit node .qa-out/site/sweep.mjs [basis]`
import { chromium, webkit } from "playwright";
const BASE = process.argv[2] ?? "http://localhost:4027";
const ENGINE = process.env.ENGINE ?? "chromium";
const WAV = new URL("./tone.wav", import.meta.url).pathname;
// Een vaste profielmap: WebKit bewaart zonder profiel geen Blobs in IndexedDB (de app heeft er wel een).
const { mkdtempSync } = await import("node:fs");
const dir = mkdtempSync("/tmp/sweep-");
const ctx = await (ENGINE === "webkit" ? webkit : chromium).launchPersistentContext(dir, { viewport: { width: 1600, height: 950 }, ...(ENGINE === "webkit" ? {} : { args: ["--mute-audio"] }) });
const b = ctx;
const p = ctx.pages()[0] ?? (await ctx.newPage());
const problems = [];
let where = "laden";
const IGNORE = [/favicon/, /Download the React DevTools/, /\[HMR\]/, /\[Fast Refresh\]/, /AudioContext was not allowed/, /hydrat/i];
p.on("pageerror", (e) => problems.push(`[${where}] paginafout: ${e.message}`));
p.on("console", (m) => {
  if (m.type() !== "error") return;
  const t = m.text();
  if (IGNORE.some((r) => r.test(t))) return;
  problems.push(`[${where}] console: ${t.slice(0, 300)}`);
});
ctx.on("page", (pg) => { if (pg !== p) pg.close().catch(() => {}); });

await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("ohmydaw-workspace"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
where = "import";
await p.locator(".lane.trk[data-track] .hd .nm").first().click();
await p.locator("input[type=file][accept^=audio]").first().setInputFiles(WAV).catch((e) => problems.push(`import: ${e.message}`));
await p.waitForTimeout(2500);

const visible = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => e.getBoundingClientRect().height > 0), sel);
const OPEN = ".ctxmenu, .drop, .selmenu, .colorpick";
const WIN = ".win-overlay, .win, .xwin, .fxwin, .tbc, .hdrc, .askover";

async function closeAll(label) {
  for (let i = 0; i < 4; i++) {
    if (!(await visible(`${OPEN}, ${WIN}, .dialog, [role=dialog]`))) return;
    await p.keyboard.press("Escape");
    await p.waitForTimeout(150);
  }
  if (await visible(`${WIN}, .dialog, [role=dialog]`)) {
    problems.push(`[${label}] venster sluit niet met Esc`);
    // dan met de hand: sluitknop
    for (const s of ["[role=dialog] button[aria-label=Close]", ".win button:has-text('×')", "button:has-text('Close')", "button:has-text('Cancel')"]) {
      const l = p.locator(s).first();
      if (await l.count()) await l.click({ timeout: 1000 }).catch(() => {});
    }
    await p.mouse.click(5, 940);
  }
}

/** Telt DOM-wijzigingen in de komende ms. */
async function mutationsDuring(fn, ms = 400) {
  await p.evaluate(() => { window.__mut = 0; window.__mo?.disconnect(); window.__mo = new MutationObserver((l) => (window.__mut += l.length)); window.__mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
  await fn();
  await p.waitForTimeout(ms);
  return p.evaluate(() => { window.__mo.disconnect(); return window.__mut; });
}

const SKIP = /own window|projects|delete|quit|log ?out|sign out|new edit|new mix|new window|open in|reload|check for updates|clean up|import|locate|search a folder|show in|tap/i;

async function menuSweep(view) {
  const menus = await p.locator(".appbar button.m").allInnerTexts();
  for (const m of menus) {
    if (m === "Keys") continue; // de mapping-stand vangt elke klik; eigen test: keysview.mjs
    where = `${view} > ${m}`;
    await closeAll(where);
    const btn = p.locator(".appbar button.m", { hasText: m }).first();
    if (!(await btn.click({ timeout: 3000 }).then(() => true, () => false))) { problems.push(`[${where}] menuknop niet te klikken (iets ligt eroverheen)`); continue; }
    await p.waitForTimeout(250);
    if (!(await visible(".appbar .drop"))) {
      // een knop zonder menu opent iets of zet iets om; Esc moet het weer sluiten
      await closeAll(where);
      continue;
    }
    const items = await p.locator(".appbar .drop button:visible, .appbar .drop [role=menuitem]:visible").allInnerTexts();
    await p.keyboard.press("Escape");
    for (let i = 0; i < items.length; i++) {
      const name = items[i].replace(/\s+/g, " ").trim();
      if (!name || SKIP.test(name)) continue;
      where = `${view} > ${m} > ${name}`;
      await closeAll(where);
      if (!(await btn.click({ timeout: 3000 }).then(() => true, () => false))) { problems.push(`[${where}] menuknop niet te klikken (iets ligt eroverheen)`); await p.keyboard.press("Escape"); continue; }
      await p.waitForTimeout(150);
      const it = p.locator(".appbar .drop button:visible, .appbar .drop [role=menuitem]:visible").nth(i);
      if (!(await it.count())) continue;
      if (await it.isDisabled().catch(() => false)) continue;
      const n = await mutationsDuring(() => it.click({ timeout: 1500 }).catch((e) => problems.push(`[${where}] klik lukt niet: ${e.message.split("\n")[0]}`)));
      // Het menu zelf gaat dicht (dat is ook een wijziging); minder dan 3 is "er gebeurde niets".
      if (n < 3) problems.push(`[${where}] doet niets zichtbaars (${n} wijzigingen)`);
      await closeAll(where);
    }
  }
}

const RIGHT = [
  ["spoorkop", ".lane.trk[data-track]:not(.special) .hd .nm"],
  ["spoorkop leeg", ".lane.trk[data-track]:not(.special) .hd"],
  ["region", ".lane.trk[data-track] .clip"],
  ["baan leeg", ".lane.trk[data-track]:not(.special) > .tl"],
  ["click-spoor", ".lane.special-click .hd"],
  ["liniaal", ".rulers .lane.ruler:not(.hdpad) > .tl"],
  ["liniaalkop", ".rulers .lane.ruler:not(.hdpad) > .hd"],
  ["play", ".b.play"],
  ["record", ".b.rec"],
  ["tempo", ".tempowrap, .tempobox"],
  ["fader", ".lane.trk[data-track]:not(.special) .mfader, .lane.trk[data-track]:not(.special) [class*=fader]"],
  ["lege plek onder sporen", ".lanefill"],
];
const RIGHT_MIX = [
  ["strook naambordje", ".strip[data-strip]:not([data-strip^='__']) .plate"],
  ["strook fader", ".strip[data-strip]:not([data-strip^='__']) .mfader"],
  ["insert", ".strip[data-strip]:not([data-strip^='__']) .sec.ins .slot"],
  ["send", ".strip[data-strip]:not([data-strip^='__']) .sec.snd .slot"],
  ["solo", ".strip[data-strip]:not([data-strip^='__']) .b.solo"],
  ["master fader", ".strip[data-strip='__master'] .mfader, .strip.master .mfader"],
];

async function rightSweep(view, list) {
  for (const [name, sel] of list) {
    where = `${view} rechtsklik ${name}`;
    await closeAll(where);
    const el = p.locator(sel).first();
    if (!(await el.count()) || !(await el.isVisible().catch(() => false))) { console.log("--  ", where, "niet gevonden"); continue; }
    const box = await el.boundingBox();
    const x = box.x + Math.min(12, box.width / 2), y = box.y + Math.min(8, box.height / 2);
    await p.mouse.click(x, y, { button: "right" });
    await p.waitForTimeout(250);
    const a = await visible(OPEN);
    if (!a) { problems.push(`[${where}] geeft geen menu`); continue; }
    // Ligt het menu over de plek waar je klikte, dan raakt een tweede klik het menu zelf: niet te testen.
    const covered = await p.evaluate(({ x, y, OPEN }) => !!document.elementFromPoint(x, y)?.closest(OPEN), { x, y, OPEN });
    if (covered) { await closeAll(where); continue; }
    await p.mouse.click(x, y, { button: "right" });
    await p.waitForTimeout(250);
    const c = await visible(OPEN);
    if (c) problems.push(`[${where}] tweede rechtsklik sluit het menu niet`);
    await closeAll(where);
  }
}

async function toView(v) {
  where = `naar ${v}`;
  await closeAll(where);
  await p.locator(".views button", { hasText: new RegExp(`^${v}$`) }).first().click({ timeout: 3000 }).catch(() => problems.push(`[${where}] knop niet gevonden`));
  await p.waitForTimeout(1200);
}
await rightSweep("Edit", RIGHT);
await toView("Mix");
await rightSweep("Mix", RIGHT_MIX);
await toView("Edit");
await menuSweep("Edit");
await toView("Mix");
await menuSweep("Mix");

console.log(`\n${ENGINE}: ${problems.length} probleem/problemen`);
for (const x of [...new Set(problems)]) console.log("FOUT", x);
await b.close();
process.exit(problems.length ? 1 : 0);
