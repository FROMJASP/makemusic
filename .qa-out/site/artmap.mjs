// Expression map (articulaties per noot), headless met een nagebootste app. DEVLOG=1 maakt het devlog-beeld.
import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT", e.message));
await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-plugins"); localStorage.setItem("ohmydaw-dev-engine", "new"); });
if (!(await p.getByRole("button", { name: /create/i }).count())) await p.locator(".pj-btn.primary").click();
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.waitForTimeout(800);
await ctx.addInitScript(() => {
  const SR = 48000;
  const log = (window.__calls = []);
  let dirtyOnce = true;
  const info = () => ({ sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake", lowLatency: false, lowLatencyRefused: false });
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      log.push([cmd, args && !(args instanceof Uint8Array) ? JSON.stringify(args) : ""]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info();
        case "engine_missing_samples": return [];
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 6, inputLatencyMs: 6, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        case "plugins_scan": await new Promise((r) => setTimeout(r, 300)); return { plugins: [
          { format: "clap", path: "/x/Surge XT Effects.clap", id: "org.surge-synth-team.surge-xt-fx", name: "Surge XT Effects", vendor: "Surge Synth Team", version: "1.3.4", features: ["audio-effect", "reverb"] },
          { format: "clap", path: "/x/Surge XT.clap", id: "org.surge-synth-team.surge-xt", name: "Surge XT", vendor: "Surge Synth Team", version: "1.3.4", features: ["instrument"] },
        ], failed: [] };
        case "engine_plugin_status": {
          // Een instrument-plug-in heet in de motor inst:<spoor>.
          const ids = [...new Set(log.filter((c) => c[0] === "engine_set_arrangement" && c[1].includes('"type":"plugin","plugin"')).flatMap((c) => [...c[1].matchAll(/"id":"([0-9a-f-]{36})"[^{]*?"instrument":\{"type":"plugin"/g)].map((m) => `inst:${m[1]}`)))];
          const dirty = dirtyOnce && ids.length ? (dirtyOnce = false, ids) : [];
          return { plugins: ids.map((id) => ({ id, name: "Surge XT", latency: 0, error: null })), dirty, crashed: false, restarted: false };
        }
        case "engine_plugin_state": return window.__pstate ?? "c3RhdGUtMQ==";
        // De plug-in neemt een gezette toestand over.
        case "engine_plugin_set_state": window.__pstate = args.state; return true;
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2000);
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
// Een MIDI-blok met twee noten, dan Surge XT als instrument.
const lane0 = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
await p.mouse.dblclick(lane0.x + 10, lane0.y + lane0.height - 8);
await p.waitForTimeout(800);
const area = await p.locator(".proll .prbody").first().boundingBox();
// Twee noten zetten met een klik in het raster.
const rowY = area.y + area.height * 0.4;
await p.mouse.click(area.x + 160, rowY);
await p.waitForTimeout(200);
await p.mouse.click(area.x + 320, rowY);
await p.waitForTimeout(400);
ok("twee noten", (await p.locator(".proll .prn").count()) === 2, String(await p.locator(".proll .prn").count()));
await p.locator(".lane .instbtn").first().click();
await p.waitForTimeout(600);
await p.keyboard.press("Escape");
await p.locator(".lane .instbtn").first().click({ button: "right" });
await p.waitForTimeout(300);
await p.locator(".ctxmenu button", { hasText: /^Instrument plug-ins…/ }).click();
await p.waitForTimeout(400);
await p.locator(".plugpick .pp-row", { hasText: "Surge XT" }).first().click();
await p.waitForTimeout(2500);
await p.keyboard.press("Escape");
// Expression map: menu van het instrument, sjabloon Keyswitches.
await p.locator(".lane .instbtn").first().click({ button: "right" });
await p.waitForTimeout(300);
ok("menu: Expression map", (await p.locator(".ctxmenu button", { hasText: "Expression map" }).count()) === 1, JSON.stringify(await p.locator(".ctxmenu button").allInnerTexts()));
await p.locator(".ctxmenu button", { hasText: "Expression map" }).click();
await p.waitForTimeout(300);
await p.locator(".artwin .arttpl button", { hasText: "Keyswitches" }).click();
await p.waitForTimeout(300);
ok("zes articulaties", (await p.locator(".artwin .artrow[data-art]").count()) === 6);
// Staccato op D1 (26) zetten in plaats van C#1: typen in het key-veld.
const key = p.locator('.artwin .artrow[data-art="ks2"] input[data-f="key"]');
await key.fill("D1");
await key.press("Tab");
await p.waitForTimeout(300);
ok("key-veld leest een notenaam", (await key.inputValue()) === "D1");
await p.locator(".artwin .wt .x").click();
// De tweede noot krijgt Staccato via het notenmenu.
const second = p.locator(".proll .prn").nth(1);
await second.click({ button: "right" });
await p.waitForTimeout(300);
const row = p.locator(".ctxmenu .choice, .ctxmenu [data-kind='choice']").filter({ hasText: "Articulation" }).first();
ok("notenmenu: Articulation", (await row.count()) === 1, JSON.stringify(await p.locator(".ctxmenu").first().innerText()));
await row.locator("button", { hasText: /^stc$/ }).click();
await p.waitForTimeout(300);
await p.keyboard.press("Escape");
ok("label op de noot", (await p.locator(".proll .prn .prart").allInnerTexts()).join() === "stc", JSON.stringify(await p.locator(".proll .prn .prart").allInnerTexts()));
if (process.env.DEVLOG) {
  // Het venster en de piano roll samen in beeld (zonder het dev-knopje).
  await p.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await p.locator(".lane .instbtn").first().click({ button: "right" });
  await p.waitForTimeout(300);
  await p.locator(".ctxmenu button", { hasText: "Expression map" }).click();
  await p.waitForTimeout(400);
  const w = await p.locator(".artwin").boundingBox();
  const r = await p.locator(".proll").first().boundingBox();
  const x = Math.min(w.x, r.x) - 8, y = Math.min(w.y, r.y) - 8;
  await p.screenshot({ path: "public/devlog/expression-map.jpg", type: "jpeg", quality: 86, clip: { x, y, width: Math.min(1440 - x, Math.max(w.x + w.width, r.x + Math.min(r.width, 1000)) - x + 8), height: Math.min(860 - y, Math.max(w.y + w.height, r.y + r.height) - y + 8) } });
  await p.locator(".artwin .wt .x").click();
}
// Stilstaand rekent de studio het arrangement pas bij Play (nagebootste motor: geen geluid).
await p.locator(".proll .dh button[title='Close']").first().click().catch(() => {});
await p.keyboard.press("Space");
await p.waitForTimeout(1500);
await p.keyboard.press("Space");
await p.waitForTimeout(300);
const arr = (await p.evaluate(() => window.__calls)).filter((c) => c[0] === "engine_set_arrangement").pop()?.[1] ?? "";
const spec = JSON.parse(arr);
const tr = (spec.spec ?? spec).tracks?.find((t) => t.instrument?.type === "plugin") ?? JSON.parse(arr.match(/"tracks":(\[.*\])/)?.[1] ?? "[]").find?.((t) => t.instrument);
const pitches = (tr?.notes ?? []).map((n) => n.pitch);
console.log("noten naar de motor:", JSON.stringify((tr?.notes ?? []).map((n) => [Math.round(n.start * 1000) / 1000, n.pitch])));
ok("keyswitch C1 voor de eerste noot, D1 voor de tweede", pitches.filter((x) => x < 36).join() === "24,26" && pitches.length === 4, JSON.stringify(pitches));
// Na herladen blijven map en articulatie staan.
await p.waitForTimeout(1500);
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2500);
const arr2 = (await p.evaluate(() => window.__calls)).filter((c) => c[0] === "engine_set_arrangement").pop()?.[1] ?? "";
ok("na herladen nog de keyswitches", arr2.includes('"pitch":24') && arr2.includes('"pitch":26'));
await b.close();
console.log(fails ? `${fails} fout` : "alles goed");
process.exit(fails ? 1 : 0);
