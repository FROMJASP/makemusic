// Chains als bestand (docs/rack.md): de keten van een spoor bewaren, op een ander spoor laden (vervangen of erbij),
// exporteren als .omdchain (zonder paden), importeren (ook een kapot of kwaad bestand), en de plek Chains in de Browser.
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { done, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript(() => localStorage.setItem("ohmydaw-test", "1"));
await newProject(p);
const cmd = (id) => p.evaluate((x) => window.__ohmydawTest.cmd(x), id);
const names = () => p.locator(".rack .rkcol .rkt").allInnerTexts();
const toast = () => p.locator(".toasts .toast").last().innerText().catch(() => "");
const chainMenu = async () => {
  await p.locator(".rack .rkchain").click();
  await p.waitForTimeout(150);
};
const choice = (row, opt) => p.locator(".ctxmenu .choice", { hasText: row }).first().locator("button", { hasText: new RegExp(`^${opt}$`) }).click();

const lanes = () => p.evaluate(() => [...new Set([...document.querySelectorAll(".lane.trk[data-track]:not(.special)")].map((e) => e.getAttribute("data-track")))]);
await p.locator(".lane.trk[data-track]:not(.special) .hd .nm").first().click();
await cmd("rack");
await p.waitForTimeout(300);
for (const n of ["EQ", "Compressor"]) {
  await p.locator(".rack .rkadd").click();
  await p.locator(".ctxmenu button", { hasText: new RegExp(`^${n}$`) }).first().click();
  await p.waitForTimeout(250);
  if (await p.locator(".fxwin").count()) await p.locator(".fxwin .wt button[aria-label]").last().click();
}
await p.locator(".rack .rkcol").nth(0).locator(".rkpow").click();
await p.waitForTimeout(200);

// Bewaren.
await chainMenu();
await p.locator(".ctxmenu button", { hasText: /^Save chain/ }).click();
await p.locator(".asktext").fill("My vocal");
await p.keyboard.press("Enter");
await p.waitForTimeout(300);
ok(/My vocal/.test(await toast()), "bewaard", await toast());

// Een tweede spoor: het rack volgt, en de chain laden vervangt.
await cmd("newMono");
await p.waitForTimeout(500);
const [, t2] = await lanes();
await p.locator(`.lane.trk[data-track="${t2}"] .hd .nm`).first().click();
await p.waitForTimeout(300);
ok((await p.locator(".rack .rkcol").count()) === 0, "rack volgt het nieuwe spoor (leeg)");
await chainMenu();
await choice("My vocal", "Replace");
await p.waitForTimeout(300);
ok(JSON.stringify(await names()) === JSON.stringify(["EQ", "Compressor"]), "geladen op het tweede spoor", (await names()).join(","));
ok(await p.locator(".rack .rkcol").nth(0).evaluate((e) => e.classList.contains("byp")), "bypass kwam mee");
await chainMenu();
await choice("My vocal", "Add");
await p.waitForTimeout(300);
ok((await p.locator(".rack .rkcol").count()) === 4, "erbij: vier inserts", await p.locator(".rack .rkcol").count());

// Exporteren.
await chainMenu();
const dl = p.waitForEvent("download");
await p.locator(".ctxmenu button", { hasText: /^Export \.omdchain/ }).click();
const file = await (await dl).path();
const text = readFileSync(file, "utf8");
const json = JSON.parse(text);
ok(json.format === "ohmydaw-chain" && json.inserts.length === 4, "export is een chain met vier inserts");
ok(!/"path"|"id":\s*"fx/.test(text), "geen paden of id's van het project in het bestand");

// Importeren: een chain met een plug-in die hier niet is, en een kapot bestand.
const dir = mkdtempSync(join(tmpdir(), "chain-"));
const good = join(dir, "Pro.omdchain");
writeFileSync(good, JSON.stringify({ format: "ohmydaw-chain", v: 1, name: "Pro chain", kind: "audio", inserts: [
  { type: "plugin", params: {}, plugin: { format: "vst3", id: "ABC", name: "Pro-Q 3", vendor: "FabFilter", path: "/evil" }, state: "AAEC" },
  { type: "delay", params: { time: 0.25 } },
] }));
const bad = join(dir, "Bad.omdchain");
writeFileSync(bad, "<script>alert(1)</script>");
await chainMenu();
let fc = p.waitForEvent("filechooser");
await choice("Import .omdchain", "Replace");
await (await fc).setFiles(good);
await p.waitForTimeout(500);
ok(JSON.stringify(await names()) === JSON.stringify(["Pro-Q 3", "Delay"]) || (await names()).length === 2, "import vervangt", (await names()).join(","));
await chainMenu();
fc = p.waitForEvent("filechooser");
await choice("Import .omdchain", "Add");
await (await fc).setFiles(bad);
await p.waitForTimeout(400);
ok(/not a chain/.test(await toast()), "kapot bestand: melding", await toast());
ok((await p.locator(".rack .rkcol").count()) === 2, "kapot bestand verandert niets");

// De Browser: plek Chains, met beide chains (de import kwam erbij).
await cmd("toggleBrowser");
await p.waitForTimeout(400);
await p.locator(".places .pl", { hasText: "Chains" }).click();
await p.waitForTimeout(300);
const rows = await p.locator(".browser .row, .browser [data-key^='ch:'], .blist .r").allInnerTexts().catch(() => []);
const txt = await p.locator(".browser, .brw, [class*=browser]").first().innerText();
ok(/My vocal/.test(txt) && /Pro chain/.test(txt), "Chains in de Browser", rows.length);

await done(ctx, errors);
