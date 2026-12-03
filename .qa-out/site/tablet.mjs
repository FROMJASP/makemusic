// De tablet (docs/tablet.md): een tablet van 1180x820 met touch en een telefoon tegelijk
// tegen de losse Remote-server, de studio in een gewone browser als app.
// Kijken, region verplaatsen en knippen met de vinger, undo in de app, mixer (mute, insert
// met effectvenster), playhead tijdens afspelen.
// node .qa-out/site/tablet.mjs   (dev-server op :4027; bouwt en start de server zelf)
import { chromium } from "playwright";
import { spawn, execSync } from "node:child_process";

const PORT = 4851, KEY = "tabkey";
const BASE = process.env.BASE || "http://localhost:4027";
const SRV = `127.0.0.1:${PORT}`;
execSync(". ~/.cargo/env && cargo build -q -p ohmydaw-remote --example serve", { stdio: "inherit", shell: "/bin/zsh" });
const srv = spawn("target/debug/examples/serve", [".studio-out", String(PORT), KEY], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => srv.stdout.once("data", r));

let fails = 0;
const ok = (c, m, extra = "") => { console.log(c ? "OK  " : "FOUT", m, extra); if (!c) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pairToken = async (name) => {
  const { code } = await fetch(`http://${SRV}/host/pair?key=${KEY}`, { method: "POST" }).then((r) => r.json());
  const r = await fetch(`http://${SRV}/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name }) }).then((r) => r.json());
  return r.token;
};

const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const studio = await b.newPage({ viewport: { width: 1440, height: 860 } });
  studio.on("pageerror", (e) => console.log("studio FOUT", e.message));
  await studio.addInitScript(([s, k]) => localStorage.setItem("ohmydaw-dev-remote", `${s}|${k}`), [SRV, KEY]);
  await studio.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
  await studio.evaluate(() => localStorage.removeItem("ohmydaw-layout"));
  await studio.getByRole("button", { name: /create/i }).first().click();
  await studio.waitForURL(/studio\/(local|file)/);
  await studio.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await wait(1500);
  await studio.locator(".lane.trk[data-track] .hd .nm").first().click();
  await studio.locator("input[type=file][accept^=audio]").first().setInputFiles(".qa-out/site/tone.wav");
  await wait(1500);
  const regions = (p) => p.locator(".clip.rg");
  ok((await regions(studio).count()) === 1, "studio: een region");

  // De tablet.
  const tctx = await b.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });
  const tab = await tctx.newPage();
  tab.on("pageerror", (e) => console.log("tablet FOUT", e.message));
  const token = await pairToken("iPad");
  await tab.addInitScript((t) => { localStorage.setItem("ohmydaw-remote-token", t); addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = "nextjs-portal{display:none!important}"; document.head.append(st); }); }, token);
  await tab.goto(`${BASE}/studio/tablet?ws=${SRV}`, { waitUntil: "load" });
  await tab.waitForSelector(".clip.rg", { timeout: 15000 });
  ok(true, "tablet: Edit-venster met de region");
  await tab.screenshot({ path: ".qa-out/site/tablet-edit.png" });

  // De telefoon tegelijk.
  const pctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phone = await pctx.newPage();
  const ptoken = await pairToken("iPhone");
  await phone.addInitScript((t) => localStorage.setItem("ohmydaw-remote-token", t), ptoken);
  await phone.goto(`${BASE}/remote/?ws=${SRV}`, { waitUntil: "load" });
  await phone.waitForSelector(".transport", { timeout: 10000 });
  ok(true, "telefoon tegelijk verbonden");

  const cdp = await tctx.newCDPSession(tab);
  const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) });
  const sbox = async () => (await regions(studio).first().boundingBox()).x - (await studio.locator(".lane.trk[data-track] > .tl").first().boundingBox()).x;

  // Region verplaatsen met een vinger op de tablet: de app krijgt het.
  const x0 = await sbox();
  const r0 = await regions(tab).first().boundingBox();
  const ry = r0.y + r0.height * 0.8;
  await touch("touchStart", [[r0.x + 20, ry]]);
  for (let i = 1; i <= 10; i++) { await touch("touchMove", [[r0.x + 20 + i * 15, ry]]); await wait(16); }
  await touch("touchEnd", []);
  await wait(800);
  const x1 = await sbox();
  ok(x1 - x0 > 60, "tablet verplaatst, de app volgt", `${Math.round(x0)} -> ${Math.round(x1)}`);

  // Knippen: lang drukken, Split.
  const r1 = await regions(tab).first().boundingBox();
  await touch("touchStart", [[r1.x + r1.width * 0.4, ry]]);
  await wait(700);
  await touch("touchEnd", []);
  await wait(300);
  await tab.locator(".ctxmenu button", { hasText: /^Split/ }).first().tap();
  await wait(800);
  ok((await regions(studio).count()) === 2, "geknipt op de tablet, de app heeft twee regions", String(await regions(studio).count()));

  // Undo in de app: de tablet volgt.
  await studio.keyboard.press("ControlOrMeta+z");
  await wait(800);
  ok((await regions(tab).count()) === 1, "undo in de app, tablet weer een region", String(await regions(tab).count()));

  // Mixer op de tablet: mute en een EQ met zijn venster.
  await tab.locator(".views .b", { hasText: "Mix" }).first().tap();
  await tab.waitForSelector(".mixer", { timeout: 5000 });
  const strip = tab.locator(".mixer .strip").filter({ hasText: "Guitar" }).first();
  await strip.locator("button", { hasText: /^M$/ }).first().tap();
  await wait(600);
  const muted = await studio.evaluate(() => [...document.querySelectorAll(".lane.trk[data-track] .hd button")].some((x) => x.textContent === "M" && /\bon\b/.test(x.className)));
  ok(muted, "mute op de tablet, de app dempt");
  await tab.screenshot({ path: ".qa-out/site/tablet-mix.png" });
  await strip.locator(".sec.ins .slot.fx.add").first().tap();
  await wait(300);
  await tab.screenshot({ path: ".qa-out/site/tablet-insmenu.png" });
const eq = tab.locator(".ctxmenu button", { hasText: /EQ/ }).first();
  if (await eq.count()) { await eq.tap(); await wait(800); }
  ok((await tab.locator(".fxwin").count()) > 0, "effectvenster open op de tablet");
  await studio.locator(".views .b", { hasText: "Mix" }).first().click();
await wait(400);
const ins = (await studio.locator(".mixer .slot.fx.on").count()) > 0;
  ok(ins, "de app heeft de EQ");
  await tab.screenshot({ path: ".qa-out/site/tablet-fx.png" });

  // Afspelen in de app: de playhead op de tablet loopt.
  await tab.locator(".views .b", { hasText: "Edit" }).first().tap();
  await wait(400);
  await studio.keyboard.press("Space");
  await wait(300);
  const ph = () => tab.evaluate(() => { const e = document.querySelector(".playhead, .ph-line, .phd"); return e ? e.getBoundingClientRect().x : null; });
  const p0 = await ph();
  await wait(1200);
  const p1 = await ph();
  await studio.keyboard.press("Space");
  ok(p0 !== null && p1 !== null && p1 > p0, "playhead loopt op de tablet", `${p0} -> ${p1}`);

  // Een nieuwe tablet zonder token: koppelen op de telefoonpagina, dan terug naar Edit.
  const nctx = await b.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });
  const nt = await nctx.newPage();
  await nt.goto(`${BASE}/studio/tablet?ws=${SRV}`, { waitUntil: "load" });
  await nt.waitForURL(/\/remote\/?\?next=tablet&ws=/, { timeout: 10000 });
  const { code } = await fetch(`http://${SRV}/host/pair?key=${KEY}`, { method: "POST" }).then((r) => r.json());
  // Het adres van de server meegeven zoals de QR dat doet (hier ?ws=).
  await nt.goto(`${BASE}/remote/?ws=${SRV}&next=tablet#c=${code}`, { waitUntil: "load" });
  await nt.click(".go");
  await nt.waitForURL(/\/studio\/tablet/, { timeout: 10000 });
  await nt.waitForSelector(".clip.rg", { timeout: 15000 });
  ok(true, "nieuwe tablet: koppelen en terug naar Edit");
  // Op een breed scherm heeft de telefoonpagina een knop naar Edit.
  await nt.goto(`${BASE}/remote/?ws=${SRV}`, { waitUntil: "load" });
  await nt.waitForSelector(".top .totab", { timeout: 10000 });
  ok(await nt.locator(".top .totab").isVisible(), "knop Edit op de telefoonpagina (breed)");
  ok(!(await phone.locator(".top .totab").isVisible()), "geen knop Edit op de telefoon (smal)");
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `${fails} fout` : "alles goed");
process.exit(fails ? 1 : 0);
