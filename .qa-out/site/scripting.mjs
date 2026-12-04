// Scripts (docs/scripting.md): in het sneltoetsenvenster een voorbeeld uitvoeren (één undo), een toets geven (een toets
// van een commando wordt geweigerd) en met de toets uitvoeren, en een script dat fetch probeert of blijft hangen.
// node .qa-out/site/scripting.mjs [basis-url]   DEVLOG=1 maakt het devlog-beeld.
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.removeItem("ohmydaw-scripts"));
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const mod = process.platform === "darwin" ? "Meta" : "Control";
const names = () => p.locator(".lane.trk[data-track]:not(.special) .nm").allTextContents();
const first = (await names())[0];
const toast = () => p.locator(".toasts .toast").allTextContents().then((x) => x.join(" | "));

await p.keyboard.press(`${mod}+Slash`);
await p.waitForTimeout(600);
const row = (id) => p.locator(`.scripts .scrrow[data-script="${id}"]`);
ok("voorbeelden in de lijst", (await p.locator(".scripts .scrrow").count()) === 5);
await row("ex-number").locator("button", { hasText: "▶" }).click();
await p.waitForTimeout(800);
ok("uitgevoerd op het project", (await names())[0] === `1 ${first}`, (await names())[0]);
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
await p.keyboard.press(`${mod}+z`);
await p.waitForTimeout(500);
ok("één undo terug", (await names())[0] === first, (await names())[0]);

// Een toets: Mod+Alt+M is van Modulators en wordt geweigerd; Mod+Alt+9 mag.
await p.keyboard.press(`${mod}+Slash`);
await p.waitForTimeout(500);
await row("ex-number").locator(".key").click();
await p.keyboard.press(`${mod}+Alt+KeyM`);
await p.waitForTimeout(200);
ok("toets van een commando geweigerd", /Already used by/.test(await p.locator(".scripts .scrnote").textContent().catch(() => "")));
await p.keyboard.press(`${mod}+Alt+Digit9`);
await p.waitForTimeout(200);
const keyText = await row("ex-number").locator(".key").textContent();
ok("toets gezet", keyText !== "No key" && /9/.test(keyText), keyText);
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
await p.mouse.click(700, 500);
await p.keyboard.press(`${mod}+Alt+Digit9`);
await p.waitForTimeout(800);
ok("uitgevoerd met de toets", (await names())[0] === `1 ${first}`, (await names())[0]);

// Een eigen script dat naar buiten wil, en een dat blijft hangen.
await p.keyboard.press(`${mod}+Slash`);
await p.waitForTimeout(500);
const own = async (code) => {
  await p.locator(".scripts .scradd").click();
  await p.locator(".scripts .scredit textarea").fill(code);
  await p.locator(".scripts .scredit .btns button", { hasText: "Run" }).click();
};
await own(`log(typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts, typeof navigator, typeof WorkerGlobalScope.prototype.fetch); project.tracks[0].name = "Net";`);
await p.waitForTimeout(1200);
ok("geen netwerk in de worker", /undefined undefined undefined undefined undefined undefined/.test(await toast()), await toast());
if (process.env.DEVLOG) {
  await p.locator(".scripts").screenshot({ path: "public/devlog/scripts.jpg", quality: 85 });
}
await own(`await import("https://example.com/x.js");`);
await p.waitForTimeout(600);
ok("import geweigerd", /cannot load code/.test(await toast()), await toast());
await own(`while (true) {}`);
await p.waitForTimeout(6000);
ok("hangend script gestopt", /longer than 5 s/.test(await toast()), await toast());

// v2: een script dat het transport wil. De eerste keer vraagt de studio het; daarna niet meer; intrekken vraagt opnieuw.
const dialog = () => p.locator(".ask[role=alertdialog]").filter({ hasText: "Allow script?" });
await own(`// @allow transport\nohmydaw.setLoop(1, 3);\nohmydaw.locate(1);\nlog("bpm", ohmydaw.transport.bpm);`);
await p.waitForTimeout(600);
ok("vraagt toestemming", (await dialog().count()) === 1 && /read and control playback/.test(await dialog().innerText().catch(() => "")));
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/script-perms.jpg", quality: 85, clip: { x: 360, y: 260, width: 720, height: 340 } });
await dialog().getByRole("button", { name: "Allow", exact: true }).click();
await p.waitForTimeout(1000);
ok("draait met transport", /bpm \d+/.test(await toast()), await toast());
await p.locator(".scripts .scredit .btns button", { hasText: "Run" }).click();
await p.waitForTimeout(800);
ok("tweede keer geen vraag", (await dialog().count()) === 0);
ok("recht staat bij het script", (await p.locator(".scripts .scrperms button").count()) === 1);
await p.locator(".scripts .scrperms button").first().click();
await p.waitForTimeout(300);
await p.locator(".scripts .scredit .btns button", { hasText: "Run" }).click();
await p.waitForTimeout(600);
ok("na intrekken weer de vraag", (await dialog().count()) === 1);
await dialog().getByRole("button", { name: "Don't allow" }).click();
await p.waitForTimeout(500);
ok("geweigerd: draait niet", /not allowed/.test(await toast()), await toast());
ok("studio blijft werken", (await names()).length > 0);
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
