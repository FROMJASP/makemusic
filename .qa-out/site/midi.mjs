// MIDI-sporen: spoor toevoegen, piano roll, noten tekenen, slepen, langer maken,
// velocity, quantize, wissen, undo, het blok op de tijdlijn, instrument kiezen,
// knippen en bewaren na herladen. Zonder geluid (de noten klinken alleen in de motor).
import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);

// Eén soort spoor: dubbelklik op een lege plek van het gewone spoor maakt een MIDI-blok.
ok("gewoon spoor zonder instrument", (await p.locator(".lane .instbtn").count()) === 0);
const lane0 = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
await p.mouse.dblclick(lane0.x + 10, lane0.y + lane0.height - 8);
await p.waitForTimeout(700);
ok("instrumentknop verschijnt (eigen instrument, gestreept)", (await p.locator(".lane .instbtn.auto").count()) === 1);
ok("blok op de tijdlijn", (await p.locator(".clip.mc").count()) === 1);
ok("piano roll open", (await p.locator(".proll").count()) === 1);
ok("opnameknop op een instrumentspoor (MIDI-opname)", (await p.locator(".lane.trk[data-track]").first().locator(".b.rec").count()) === 1);

const grid = p.locator(".proll .prgrid");
const g = await grid.boundingBox();
const body = await p.locator(".proll .prbody").boundingBox();
// Waar staat C4 (60)? De bovenkant van de rij is (127 - 60) * 12 in het raster.
const rowY = (pitch) => g.y + (127 - pitch) * 12 + 6;
const beatX = (beat) => g.x + beat * 40;
console.log("raster", Math.round(g.x), Math.round(g.y), "zichtbaar", Math.round(body.y), Math.round(body.height));
// Klik zet een noot van een zestiende; slepen maakt hem een tel.
await p.mouse.move(beatX(0) + 3, rowY(60));
await p.mouse.down();
await p.mouse.move(beatX(1) - 1, rowY(60), { steps: 5 });
await p.mouse.up();
await p.waitForTimeout(700);
await p.mouse.click(beatX(1) + 3, rowY(64));
await p.waitForTimeout(700);
await p.mouse.click(beatX(2) + 3, rowY(67));
await p.waitForTimeout(700);
const notes = () => p.evaluate(() => [...document.querySelectorAll(".proll .prn")].map((n) => ({ t: n.getAttribute("title"), x: Math.round(n.getBoundingClientRect().x), w: Math.round(n.getBoundingClientRect().width) })));
let ns = await notes();
console.log("noten", JSON.stringify(ns));
ok("drie noten", ns.length === 3);
ok("eerste noot een tel lang", ns.some((n) => n.t.startsWith("C4") && n.w >= 38 && n.w <= 40), JSON.stringify(ns[0]));
ok("mini-weergave op het blok", (await p.locator(".clip.mc .notes rect").count()) === 3);

// Slepen: G4 een tel naar rechts en twee halve tonen omhoog.
const gNote = p.locator(".proll .prn", { hasText: "" }).filter({ has: p.locator("xpath=self::*[starts-with(@title,'G4')]") });
await p.mouse.move(beatX(2) + 12, rowY(67));
await p.mouse.down();
await p.mouse.move(beatX(3) + 12, rowY(69), { steps: 6 });
await p.mouse.up();
await p.waitForTimeout(700);
ns = await notes();
ok("noot verplaatst naar A4 op tel 3", ns.some((n) => n.t.startsWith("A4") && Math.abs(n.x - beatX(3)) <= 1), JSON.stringify(ns));
// Rechterrand: E4 langer tot tel 3.
await p.mouse.move(beatX(2) - 3, rowY(64));
await p.mouse.down();
await p.mouse.move(beatX(3) - 2, rowY(64), { steps: 6 });
await p.mouse.up();
await p.waitForTimeout(700);
ns = await notes();
ok("E4 langer (twee tellen)", ns.some((n) => n.t.startsWith("E4") && n.w >= 78 && n.w <= 80), JSON.stringify(ns));

// Velocity van de eerste noot omlaag in de velocitybaan.
const vel = await p.locator(".proll .prvel").boundingBox();
await p.mouse.move(beatX(0) + 1, vel.y + 8);
await p.mouse.down();
await p.mouse.move(beatX(0) + 1, vel.y + vel.height - 12, { steps: 4 });
await p.mouse.up();
await p.waitForTimeout(700);
ns = await notes();
const c4vel = Number(ns.find((n) => n.t.startsWith("C4"))?.t.split(/\s+/).pop());
ok("velocity omlaag", c4vel > 0 && c4vel < 40, String(c4vel));

await p.screenshot({ path: ".qa-out/site/midi-roll.png" });

// Delete wist de geselecteerde (E4 was het laatst gesleept), Ctrl+Z zet terug.
await p.locator(".proll .prgrid").focus();
await p.keyboard.press("Delete");
await p.waitForTimeout(700);
ok("Delete wist de noot", (await notes()).length === 2, String((await notes()).length));
await p.keyboard.press("ControlOrMeta+z");
await p.waitForTimeout(400);
ok("undo zet hem terug", (await notes()).length === 3, String((await notes()).length));

// Quantize: een noot los van het raster (Alt) en dan Q.
await p.keyboard.down("Alt");
await p.mouse.click(beatX(5.05), rowY(65));
await p.keyboard.up("Alt");
await p.waitForTimeout(700);
ns = await notes();
console.log("na alt-klik", JSON.stringify(ns));
const off = ns.find((n) => n.t.startsWith("F4"));
ok("noot naast het raster", off && Math.abs(off.x - beatX(5.05)) <= 1, JSON.stringify(off));
await p.locator(".proll .dh button", { hasText: "Q" }).click();
await p.waitForTimeout(700);
ns = await notes();
const q = ns.find((n) => n.t.startsWith("F4"));
ok("quantize zet hem op tel 5", q && Math.abs(q.x - beatX(5)) <= 1, JSON.stringify(q));

// Twee keer rechts klikken wist (een keer opent het menu).
await p.mouse.click(beatX(5) + 2, rowY(65), { button: "right" });
await p.waitForTimeout(80);
await p.mouse.click(beatX(5) + 2, rowY(65), { button: "right" });
await p.waitForTimeout(700);
ok("twee keer rechts wist", (await notes()).length === 3);

// Instrument kiezen: Bass.
await p.locator(".lane .instbtn").first().click();
await p.locator(".ctxmenu button", { hasText: "Bass" }).click();
await p.waitForTimeout(700);
ok("instrument Bass", (await p.locator(".lane .instbtn").first().textContent())?.includes("Bass"));
ok("gekozen instrument niet meer gestreept", (await p.locator(".lane .instbtn.auto").count()) === 0);

// Losse piano roll en terug.
await p.locator(".proll .dh button[title='Pop out']").click();
await p.waitForTimeout(700);
ok("piano roll zweeft", (await p.locator(".proll.float").count()) === 1);
await p.screenshot({ path: ".qa-out/site/midi-float.png" });
await p.locator(".proll .dh button[title='Dock at the bottom']").click();
await p.waitForTimeout(700);

// Het blok knippen: cursor op maat 2, Mod+E.
await p.locator(".proll .dh button[title='Close']").click();
const clip = await p.locator(".clip.mc").first().boundingBox();
const barW = clip.width / 4;
await p.mouse.click(clip.x + clip.width - 4, clip.y + clip.height - 6);
await p.waitForTimeout(700);
ok("blok geselecteerd", (await p.locator(".clip.mc.selected").count()) === 1);
await p.screenshot({ path: ".qa-out/site/midi-lane.png", clip: { x: 0, y: 60, width: 1100, height: 400 } });

// Herladen: alles staat er nog.
await p.waitForTimeout(2500);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
ok("na herladen: blok met drie noten", (await p.locator(".clip.mc .notes rect").count()) === 3, String(await p.locator(".clip.mc .notes rect").count()));
ok("na herladen: Bass", (await p.locator(".lane .instbtn").first().textContent())?.includes("Bass"));

// Dubbelklik op het blok opent de piano roll; Mix-venster werkt met het spoor.
const cb = await p.locator(".clip.mc").first().boundingBox();
await p.mouse.dblclick(cb.x + 20, cb.y + cb.height - 6);
await p.waitForTimeout(700);
ok("dubbelklik opent de piano roll", (await p.locator(".proll").count()) === 1);
await b.close();
console.log(fails ? `${fails} fout` : "alles goed");
