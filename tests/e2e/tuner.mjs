// Stemapparaat in de app via de motor (0.109.0): in WKWebView bestaat navigator.mediaDevices niet.
// Een nagebootste motor geeft een A van 440 Hz; het stemapparaat moet ~440 Hz tonen zonder getUserMedia.
import { appInit, done, newProject, ok, open } from "./lib.mjs";

const { ctx, p, errors } = await open({ width: 1440, height: 860 });
const { url } = await newProject(p);
await ctx.addInitScript(appInit);
await p.goto(url, { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
await p.evaluate(() => window.dispatchEvent(new CustomEvent("studio:toggle", { detail: "tuner" })));
await p.waitForTimeout(800);
const listen = p.getByRole("button", { name: /listen|start|microphone/i }).first();
if (await listen.count()) await listen.click();
await p.waitForTimeout(2500);
const text = (await p.locator("body").innerText()).replace(/\s+/g, " ");
ok(/4(39|40|41)\.\d\d Hz/.test(text), "stemapparaat hoort ~440 Hz via de motor", (text.match(/\d+\.\d\d Hz/) ?? ["geen Hz"])[0]);
await done(ctx, errors);
