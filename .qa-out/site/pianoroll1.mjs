// Piano roll stap 1 (docs/pianoroll.md): kopiëren en plakken, dupliceren, toets kiest toonhoogte,
// dempen, Ctrl-slepen kopieert, linkerrand, Shift+pijl lengte, menu (samenvoegen, legato), aanslag
// typen, twee keer rechts wist, en alles bewaard na herladen. Zonder geluid.
// node .qa-out/site/pianoroll1.mjs [basis-url]
import { chromium } from "playwright";
const BASE = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);

const lane0 = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
await p.mouse.dblclick(lane0.x + 10, lane0.y + lane0.height - 8);
await p.waitForTimeout(700);
ok("piano roll open", (await p.locator(".proll").count()) === 1);
const g = await p.locator(".proll .prgrid").boundingBox();
const rowY = (pitch) => g.y + (127 - pitch) * 12 + 6;
const beatX = (beat) => g.x + beat * 40;
const mod = process.platform === "darwin" ? "Meta" : "Control";
const notes = () => p.evaluate(() => [...document.querySelectorAll(".proll .prn")].map((n) => {
  const r = n.getBoundingClientRect();
  return { t: n.getAttribute("title"), b: parseFloat(n.style.left) / 40, x: Math.round(r.x), w: Math.round(r.width), on: n.classList.contains("on"), mute: n.classList.contains("mute") };
}));
const settle = () => p.waitForTimeout(500);

// Drie noten van een tel: C4, E4, G4 op tel 0, 1, 2.
await p.mouse.move(beatX(0) + 3, rowY(60));
await p.mouse.down();
await p.mouse.move(beatX(1) - 1, rowY(60), { steps: 5 });
await p.mouse.up();
await settle();
await p.mouse.click(beatX(1) + 3, rowY(64));
await settle();
await p.mouse.click(beatX(2) + 3, rowY(67));
await settle();
let ns = await notes();
ok("drie noten van een tel", ns.length === 3 && ns.every((n) => n.w >= 38 && n.w <= 40), JSON.stringify(ns));

// Alles kiezen, kopiëren, muis naar tel 4, plakken.
await p.keyboard.press(`${mod}+a`);
await p.keyboard.press(`${mod}+c`);
await p.mouse.move(beatX(4) + 3, rowY(62));
await p.keyboard.press(`${mod}+v`);
await settle();
ns = await notes();
ok("plakken op tel 4: zes noten", ns.length === 6, String(ns.length));
ok("geplakt begint op tel 4", ns.filter((n) => n.on).map((n) => n.x).sort((a, c) => a - c)[0] === Math.round(beatX(4)), JSON.stringify(ns.filter((n) => n.on)));
ok("selectievak toont 3 notes", (await p.locator(".proll .prsel").innerText()).includes("3 notes"));

// Toets C4 op het klavier kiest beide C's.
const key = await p.locator(".proll .pk").nth(127 - 60).boundingBox();
await p.mouse.click(key.x + 10, key.y + key.height / 2);
await settle();
ns = await notes();
ok("toets kiest alle C4's", ns.filter((n) => n.on).length === 2 && ns.filter((n) => n.on).every((n) => n.t.startsWith("C4")), JSON.stringify(ns));

// Dupliceren: de C's liggen op 0 en 4 (span 0 tot 5), dus +5 tellen.
await p.locator(".proll .prgrid").focus();
await p.keyboard.press(`${mod}+d`);
await settle();
ns = await notes();
ok("dupliceren: acht noten", ns.length === 8, String(ns.length));
ok("kopieën op tel 5 en 9", JSON.stringify(ns.filter((n) => n.on).map((n) => n.b).sort((a, c) => a - c)) === "[5,9]", JSON.stringify(ns));

// Dempen met M.
await p.keyboard.press("m");
await settle();
ns = await notes();
ok("twee gedempt", ns.filter((n) => n.mute).length === 2);
await p.keyboard.press("m");
await settle();
ok("M nog eens: niet meer gedempt", (await notes()).filter((n) => n.mute).length === 0);

// Ctrl/Cmd-slepen van E4 (tel 1) naar tel 12 kopieert.
await p.mouse.move(beatX(1) + 15, rowY(64));
await p.keyboard.down(mod);
await p.mouse.down();
await p.mouse.move(beatX(12) + 15, rowY(64), { steps: 8 });
await p.mouse.up();
await p.keyboard.up(mod);
await settle();
ns = await notes();
ok("kopie gesleept: negen noten, origineel blijft", ns.length === 9 && ns.some((n) => n.t.startsWith("E4") && n.x === Math.round(beatX(1))) && ns.some((n) => n.t.startsWith("E4") && n.x === Math.round(beatX(12))), JSON.stringify(ns.filter((n) => n.t.startsWith("E4"))));

// Linkerrand van G4 (tel 2) een halve tel naar rechts: begint op 2,5, eind blijft op 3.
await p.mouse.move(beatX(2) + 2, rowY(67));
await p.mouse.down();
await p.mouse.move(beatX(2.5) + 2, rowY(67), { steps: 6 });
await p.mouse.up();
await settle();
ns = await notes();
const g4 = ns.find((n) => n.t.startsWith("G4") && n.x < beatX(4));
ok("linkerrand: G4 van 2,5 tot 3", g4 && g4.x === Math.round(beatX(2.5)) && g4.w >= 18 && g4.w <= 20, JSON.stringify(g4));

// Shift+pijl rechts: G4 een rasterstap (1/16) langer.
await p.keyboard.press("Shift+ArrowRight");
await settle();
ns = await notes();
const g4b = ns.find((n) => n.t.startsWith("G4") && n.x < beatX(4));
ok("Shift+rechts maakt langer", g4b && g4b.w >= 28 && g4b.w <= 30, JSON.stringify(g4b));

// Aanslag typen in de kop.
const vin = p.locator(".proll .prsel input");
await vin.fill("50");
await vin.press("Enter");
await settle();
ok("aanslag 50 gezet", (await notes()).some((n) => n.t.startsWith("G4") && n.t.endsWith(" 50")));

// Menu: E4 op tel 1 en 12 kiezen, legato: E4 op 1 loopt tot 12.
await p.mouse.click(beatX(1) + 15, rowY(64));
await p.keyboard.down("Shift");
await p.mouse.click(beatX(12) + 15, rowY(64));
await p.keyboard.up("Shift");
await settle();
await p.mouse.click(beatX(1) + 15, rowY(64), { button: "right" });
await p.waitForTimeout(300);
ok("menu open", (await p.locator(".ctxmenu").count()) === 1);
if (process.env.DEVLOG) {
  const r = await p.locator(".proll").boundingBox();
  const m = await p.locator(".ctxmenu").boundingBox();
  const y = Math.max(0, Math.min(r.y, m.y - 10));
  await p.screenshot({ path: "public/devlog/pianoroll-edit.jpg", type: "jpeg", quality: 85, clip: { x: r.x, y, width: Math.min(r.width, 1100), height: Math.max(r.y + r.height, m.y + m.height + 10) - y } });
}
await p.locator(".ctxmenu button", { hasText: /^Legato/ }).click();
await settle();
ns = await notes();
const e1 = ns.find((n) => n.t.startsWith("E4") && n.x === Math.round(beatX(1)));
ok("legato: E4 van tel 1 tot 12", e1 && e1.w >= 438 && e1.w <= 440, JSON.stringify(e1));

// Twee keer rechts klikken wist.
const before = (await notes()).length;
await p.mouse.click(beatX(0) + 15, rowY(60), { button: "right" });
await p.waitForTimeout(80);
await p.mouse.click(beatX(0) + 15, rowY(60), { button: "right" });
await settle();
ok("twee keer rechts wist", (await notes()).length === before - 1, `${before} -> ${(await notes()).length}`);

await p.screenshot({ path: ".qa-out/site/pianoroll1.png" });

// Bewaard na herladen.
const count = (await notes()).length;
await p.waitForTimeout(1500);
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(1500);
const clip = await p.locator(".clip.mc").first().boundingBox();
await p.mouse.dblclick(clip.x + 20, clip.y + clip.height - 6);
await p.waitForTimeout(800);
ok("na herladen dezelfde noten", (await notes()).length === count, `${count} -> ${(await notes()).length}`);

await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles goed");
process.exit(fails ? 1 : 0);
