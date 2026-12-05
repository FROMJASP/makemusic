// Eén Customize-venster (5-12-2026): links de onderdelen, rechts de instellingen. Rechtsklik > Customize… opent op het
// juiste onderdeel; Preferences en Keyboard shortcuts openen hun onderdeel (nog eens: dicht); Esc sluit; de oude losse
// vensters bestaan niet meer; de balk verandert meteen mee.
import { done, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript(() => localStorage.setItem("ohmydaw-test", "1"));
await newProject(p);
const cmd = (id) => p.evaluate((x) => window.__ohmydawTest.cmd(x), id);
// Preferences en Keyboard shortcuts horen bij StudioMenus (ook op Projects): via hun menu-item.
const menu = (id) => p.evaluate((x) => window.__ohmydawTest.menu(`cmd:${x}`), id);
const win = p.locator(".czwin");
const section = () => win.getAttribute("data-section");

await cmd("customizeLayout");
await p.waitForTimeout(300);
ok((await win.count()) === 1, "Customize gaat open");
ok((await win.locator(".cz-nav button").count()) === 8, "acht onderdelen", await win.locator(".cz-nav button").count());
ok((await section()) === "workspace", "eerste keer op Workspace", await section());

// Toolbar: het stemapparaat uit en weer aan, de echte balk volgt.
await win.locator('[data-cz="toolbar"]').click();
const tunerReal = () => p.locator(".tools:not(.tbc-demo) .tnblock, .tools:not(.tbc-demo) .tunerbtn").count();
ok((await tunerReal()) === 1, "stemapparaat staat in de balk");
await win.locator(".tbc-demo .tunerbtn").click();
await p.waitForTimeout(200);
ok((await tunerReal()) === 0, "uitzetten in Customize haalt hem uit de balk");
await win.locator(".tbc-demo .tunerbtn").click();
await p.waitForTimeout(200);
ok((await tunerReal()) === 1, "en weer aan");

// Esc sluit; het onderdeel blijft onthouden.
await p.keyboard.press("Escape");
await p.waitForTimeout(200);
ok((await win.count()) === 0, "Esc sluit Customize");
await cmd("customizeLayout");
await p.waitForTimeout(200);
ok((await section()) === "toolbar", "opent waar je was", await section());
await cmd("customizeLayout");
await p.waitForTimeout(200);
ok((await win.count()) === 0, "de sneltoets nog eens sluit");

// Rechtsklik op een spoorkop > Customize… opent op Track headers.
await p.locator(".lane.trk[data-track]:not(.special) .hd .nm").first().click({ button: "right" });
await p.locator(".ctxmenu").getByText("Customize…", { exact: true }).click();
await p.waitForTimeout(300);
ok((await section()) === "headers", "rechtsklik spoorkop opent Track headers", await section());
ok((await win.locator(".thw-demos .thw-size").count()) === 4, "vier hoogtes");

// Preferences en Keyboard shortcuts.
await menu("preferences");
await p.waitForTimeout(200);
ok((await section()) === "prefs", "Preferences opent zijn onderdeel", await section());
ok((await win.locator(".src a").count()) >= 1, "link naar de broncode staat er (AGPL)");
await menu("hotkeys");
await p.waitForTimeout(200);
ok((await section()) === "keys", "Keyboard shortcuts opent Keys", await section());
ok((await win.locator(".hkpanel").count()) === 1 && (await win.locator(".hkpanel .mousemods").count()) === 0, "Keys zonder de muis");
await win.locator('[data-cz="mouse"]').click();
ok((await win.locator(".mousemods").count()) === 1, "Mouse als eigen onderdeel");
await menu("hotkeys");
await p.waitForTimeout(200);
ok((await section()) === "keys", "andere sneltoets wisselt van onderdeel", await section());
await menu("hotkeys");
await p.waitForTimeout(200);
ok((await win.count()) === 0, "dezelfde sneltoets nog eens sluit");

// Layout: de browser links zetten en weer verbergen.
await cmd("customizeLayout");
await win.locator('[data-cz="layout"]').click();
await win.locator('[data-panel-row="browser"] button', { hasText: "Left" }).click();
await p.waitForTimeout(300);
ok((await p.locator('[data-panel="browser"]').count()) === 1, "Layout zet de browser neer");
await win.locator('[data-panel-row="browser"] button', { hasText: "Hidden" }).click();
await p.waitForTimeout(300);
ok((await p.locator('[data-panel="browser"]').count()) === 0, "en verbergt hem");

// Workspace: Voice-over kiezen en terug.
await win.locator('[data-cz="workspace"]').click();
await win.locator('[data-ws="voiceover"] .cz-pick').click();
await p.waitForTimeout(300);
ok((await win.locator('[data-ws="voiceover"].on').count()) === 1, "Voice-over is actief");
await win.locator('[data-ws="default"] .cz-pick').click();
await p.waitForTimeout(300);
ok((await win.locator('[data-ws="default"].on').count()) === 1, "Default weer actief");

// Delen staat op één plek: in Workspace, niet meer in het View-menu.
ok((await win.locator("[data-ws-share]").count()) === 1 && (await win.locator("[data-ws-browse]").count()) === 1, "Workspace heeft Share en Browse shared");
await p.keyboard.press("Escape");
await p.locator(".appbar button.m", { hasText: /^View$/ }).click();
ok((await p.locator(".viewdrop", { hasText: "Share this workspace" }).count()) === 0, "het View-menu heeft geen deelregels meer");
await p.locator(".appbar button.m", { hasText: /^View$/ }).click();
await cmd("customizeLayout");
await p.waitForTimeout(200);

// Edit-menu in de kopbalk, ook in de Mix.
await p.keyboard.press("Escape");
await cmd("showMix");
await p.waitForTimeout(300);
await p.locator(".appbar button.m", { hasText: /^Edit$/ }).click();
await p.locator(".appbar .drop button", { hasText: "Undo History" }).click();
await p.waitForTimeout(300);
ok((await p.locator(".edwin.uh").count()) === 1, "Mix: Undo History via het Edit-menu");
await p.keyboard.press("Escape");
await cmd("showEdit");
await cmd("customizeLayout");
await p.waitForTimeout(200);

// Geen oude losse vensters.
ok((await p.locator(".thc.tbc:not(.czwin), .thc.thw:not(.czwin)").count()) === 0, "geen losse Customize-vensters meer");
await p.keyboard.press("Escape");
await done(ctx, errors);
