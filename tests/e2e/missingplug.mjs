// Ontbrekende plug-ins (docs/rack.md): een chain van iemand anders met een plug-in die hier niet is. Hij blijft in de
// keten als grijs vak met naam en formaat, één melding, vervangen kan (zelfde in een ander formaat, dezelfde soort, ons
// eigen effect), Undo zet hem terug, en zodra hij er is (na een scan) is hij gewoon weer een plug-in.
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appInit, done, newProject, ok, open } from "./lib.mjs";

const LIB = { plugins: [
  { format: "clap", id: "com.fabfilter.pro-q.3", path: "/Lib/Pro-Q 3.clap", name: "Pro-Q 3", vendor: "FabFilter", version: "3", features: ["audio-effect"] },
  { format: "au", id: "aufx:bpas:appl", path: "", name: "AUBandpass", vendor: "Apple", version: "1", features: ["audio-effect"] },
], failed: [], scannedAt: 1 };
const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript((lib) => {
  localStorage.setItem("ohmydaw-test", "1");
  localStorage.setItem("ohmydaw-dev-engine", "new");
  if (!localStorage.getItem("ohmydaw-plugins")) localStorage.setItem("ohmydaw-plugins", JSON.stringify(lib));
}, LIB);
const { url } = await newProject(p);
await ctx.addInitScript(appInit);
await p.goto(url, { waitUntil: "networkidle" });
await p.waitForTimeout(2000);
const cmd = (id) => p.evaluate((x) => window.__ohmydawTest.cmd(x), id);

const dir = mkdtempSync(join(tmpdir(), "chain-"));
const file = join(dir, "Mix bus.omdchain");
writeFileSync(file, JSON.stringify({ format: "ohmydaw-chain", v: 1, name: "Mix bus", kind: "audio", inserts: [
  { type: "plugin", params: {}, plugin: { format: "vst3", id: "BBBB", name: "Pro-Q 3", vendor: "FabFilter" }, state: "AAEC" },
  { type: "comp", params: { ratio: 2 } },
] }));
await p.locator(".lane.trk[data-track]:not(.special) .hd .nm").first().click();
await cmd("rack");
await p.waitForTimeout(300);
await p.locator(".rack .rkchain").click();
const fc = p.waitForEvent("filechooser");
await p.locator(".ctxmenu .choice", { hasText: "Import .omdchain" }).locator("button", { hasText: /^Replace$/ }).click();
await (await fc).setFiles(file);
await p.waitForTimeout(800);

const toasts = await p.locator(".toasts").innerText();
ok(/Pro-Q 3 \(VST3\)/.test(toasts) && /not on this computer/.test(toasts), "één melding met de ontbrekende plug-in", toasts.replace(/\n/g, " | "));
const col = p.locator(".rack .rkcol").first();
ok(await col.evaluate((e) => e.classList.contains("missing")), "grijs vak in de keten");
ok(/Missing: Pro-Q 3 \(VST3\)/.test(await col.innerText()), "met naam en formaat", (await col.innerText()).replace(/\n/g, " | "));

// In de Mix: het vakje grijs, het menu biedt vervangers.
await cmd("showMix");
await p.waitForTimeout(500);
const slot = p.locator(".mixer .slot.fx.on").first();
ok(await slot.evaluate((e) => e.classList.contains("missing")), "insertvak in de Mix grijs");
await slot.click({ button: "right" });
await p.waitForTimeout(200);
const menu = await p.locator(".ctxmenu").innerText();
ok(/REPLACE WITH/.test(menu) && /Pro-Q 3/.test(menu) && /EQ \(OhMyDAW\)/.test(menu), "vervangers: ander formaat en ons eigen EQ", menu.replace(/\n/g, " | "));
await p.locator(".ctxmenu button", { hasText: "EQ (OhMyDAW)" }).click();
await p.waitForTimeout(300);
ok((await p.locator(".mixer .slot.fx.on.missing").count()) === 0 && /EQ/.test(await p.locator(".mixer .slot.fx.on").first().textContent()), "vervangen door ons EQ");
await cmd("undo");
await p.waitForTimeout(300);
ok((await p.locator(".mixer .slot.fx.on.missing").count()) === 1, "Undo: de ontbrekende plug-in terug, met zijn toestand");

// Na een scan staat hij er wel: dan gewoon een plug-in.
await p.waitForTimeout(1200);
await p.evaluate(() => {
  const lib = JSON.parse(localStorage.getItem("ohmydaw-plugins"));
  lib.plugins.push({ format: "vst3", id: "BBBB", path: "/nu/Pro-Q 3.vst3", name: "Pro-Q 3", vendor: "FabFilter", version: "3", features: ["audio-effect"] });
  localStorage.setItem("ohmydaw-plugins", JSON.stringify(lib));
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2000);
await cmd("showMix");
await p.waitForTimeout(400);
ok((await p.locator(".mixer .slot.fx.on.missing").count()) === 0, "na een scan niet meer ontbrekend");

await done(ctx, errors);
