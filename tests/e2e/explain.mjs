// Het uitlegvak (5-12-2026, zoals de Info View van Ableton): standaard aan, aanwijzen toont wat een knop doet, × zet het
// uit, Customize > Preferences zet het weer aan.
import { done, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1600, height: 950 });
await ctx.addInitScript(() => localStorage.setItem("ohmydaw-test", "1"));
await newProject(p);
const box = p.locator(".xinfo");

await p.locator('.tools [data-cmd="play"]').first().hover();
await p.waitForTimeout(200);
ok((await box.count()) === 1, "aanwijzen van Play toont uitleg");
ok(/playback/i.test(await box.textContent()), "uitleg over afspelen", await box.textContent());
await p.locator(".tools .tempobox").first().hover();
await p.waitForTimeout(200);
ok(/tempo/i.test(await box.locator("b").textContent()), "blok Tempo heeft uitleg", await box.locator("b").textContent());
await p.mouse.move(800, 600);
await p.waitForTimeout(1300);
ok((await box.count()) === 0, "weg na het verlaten");

// × zet het uit.
await p.locator('.tools [data-cmd="play"]').first().hover();
await p.waitForTimeout(200);
await box.locator(".x").click();
await p.waitForTimeout(200);
ok((await box.count()) === 0, "× verbergt het vak");
await p.locator('.tools [data-cmd="record"]').first().hover();
await p.waitForTimeout(300);
ok((await box.count()) === 0, "blijft uit");
ok((await p.evaluate(() => localStorage.getItem("ohmydaw-explain"))) === "off", "onthouden op deze computer");

// Weer aan in Customize > Preferences.
await p.evaluate(() => window.__ohmydawTest.menu("cmd:preferences"));
await p.waitForTimeout(300);
await p.locator(".czwin .xtoggle input").check();
await p.keyboard.press("Escape");
await p.locator('.tools [data-cmd="record"]').first().hover();
await p.waitForTimeout(300);
ok((await box.count()) === 1 && /record/i.test(await box.textContent()), "weer aan via Preferences");

await done(ctx, errors);
