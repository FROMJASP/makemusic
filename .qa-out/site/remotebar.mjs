// Remote in de gereedschapsbalk (5-12-2026): telefoontje, klik zet Remote aan en toont QR en code onder de knop (niet
// modaal), Esc sluit en zet koppelen dicht, verbonden kleurt en telt, rechtsklik geeft apparaten en Turn off, Setup >
// Remote opent hetzelfde paneel. Nagebootste app (remote_* commando's). SHOT=<map> bewaart beelden.
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 } });
const p = await ctx.newPage();
let fails = 0;
const ok = (c, m) => { console.log(c ? "OK  " : "FOUT", m); if (!c) fails++; };
p.on("pageerror", (e) => { console.log("FOUT pagina", e.message); fails++; });
await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/local/);
await ctx.addInitScript(() => {
  const SR = 48000;
  const calls = (window.__calls = []);
  const st = (window.__rm = { enabled: false, running: false, open: false, devices: [{ id: "d1", name: "iPhone", created: 0, seen: Date.now() - 3600e3, online: false }] });
  const qr = '<svg viewBox="0 0 21 21" xmlns="http://www.w3.org/2000/svg"><rect width="21" height="21" fill="#fff"/><path d="M1 1h7v7H1zM13 1h7v7h-7zM1 13h7v7H1zM10 10h2v2h-2z" fill="#000"/></svg>';
  const info = () => ({ enabled: st.enabled, running: st.running, port: 4848, urls: ["http://192.168.1.20:4848/"], error: null, pairing: st.running && st.open ? { code: "482913", until: Date.now() + 6e5, url: "x", qr } : null, devices: st.devices });
  const eng = () => ({ sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" });
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return eng();
        case "engine_missing_samples": return [];
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 6, inputLatencyMs: 6, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [];
        case "remote_get": return info();
        case "remote_set": st.enabled = args.enabled; st.running = args.enabled; if (!st.running) st.open = false; return info();
        case "remote_pair": st.open = args.open; return info();
        case "remote_revoke": st.devices = st.devices.filter((d) => d.id !== args.id); return info();
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2000);
const shot = process.env.SHOT;
const btn = p.locator(".rmbtn").first();
ok(await btn.count(), "telefoontje in de balk");
ok(!(await btn.evaluate((e) => e.classList.contains("live"))), "niets verbonden: grijs");
await btn.click();
await p.waitForSelector(".rmpop .rm-code", { timeout: 3000 }).catch(() => {});
ok(await p.evaluate(() => window.__rm.running), "klik zet Remote aan");
ok((await p.locator(".rmpop .rm-code").innerText()) === "482 913", "zes cijfers");
ok(await p.locator(".rmpop .rm-qr svg").count(), "QR-code");
ok(/Scan with your phone camera/.test(await p.locator(".rmpop").innerText()) && /Same Wi-Fi/.test(await p.locator(".rmpop").innerText()), "korte uitleg");
ok(!(await p.locator(".win-overlay").count()), "niet modaal");
const r = await btn.boundingBox(), q = await p.locator(".rmpop").boundingBox();
ok(q.y >= r.y + r.height && q.y < r.y + r.height + 20, "paneel onder de knop");
if (shot) await p.screenshot({ path: `${shot}/remote-pop.png` });
await p.keyboard.press("Escape");
await p.waitForTimeout(300);
ok(!(await p.locator(".rmpop").count()), "Esc sluit");
ok(!(await p.evaluate(() => window.__rm.open)), "koppelen weer dicht");
// Een apparaat verbindt: kleur en aantal (bij de volgende stand).
await p.evaluate(() => { window.__rm.devices[0].online = true; window.__rm.devices.push({ id: "d2", name: "iPad", created: 0, seen: Date.now(), online: true }); });
await btn.click();
await p.waitForTimeout(400);
await p.mouse.click(700, 500);
await p.waitForTimeout(300);
ok(!(await p.locator(".rmpop").count()), "klik ernaast sluit");
ok(await btn.evaluate((e) => e.classList.contains("live")), "verbonden: gekleurd");
ok((await p.locator(".rmbtn .rmcount").innerText()) === "2", "twee apparaten");
if (shot) await p.locator(".tools").first().screenshot({ path: `${shot}/remote-bar.png` });
// Rechtsklik: apparaten, intrekken, uitzetten.
await btn.click({ button: "right" });
await p.waitForTimeout(300);
const menu = await p.locator(".ctxmenu").innerText();
ok(/Revoke iPhone/.test(menu) && /Revoke iPad/.test(menu) && /Turn off/.test(menu), "rechtsklik: apparaten en Turn off");
if (shot) await p.screenshot({ path: `${shot}/remote-menu.png` });
await p.locator(".ctxmenu").getByText("Turn off").click();
await p.waitForTimeout(300);
ok(!(await p.evaluate(() => window.__rm.running)), "Turn off: geen server meer");
// Setup > Remote opent hetzelfde paneel.
await p.locator(".appbar, header").getByText("Setup", { exact: true }).first().click();
await p.getByRole("button", { name: /^Remote…$/ }).click();
await p.waitForTimeout(500);
ok(await p.locator(".rmpop").count(), "Setup > Remote opent het paneel onder de knop");
ok(!(await p.locator(".win-overlay").count()), "en niet het oude venster");
console.log(fails ? `${fails} FOUT` : "Remote in de balk: alles klopt");
await b.close();
process.exit(fails ? 1 : 0);
