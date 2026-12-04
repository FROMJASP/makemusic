// Punch in/out (docs/punch.md) headless met een nagebootste motor: auto punch uit de selectie zet de balk op de
// liniaal, opnemen speelt vanaf het punch-bereik en de opname wordt monster-exact een region op het bereik; quick punch
// zet de punten tijdens het afspelen. DEVLOG=1 maakt public/devlog/punch.jpg en auto-input.jpg.
import { chromium } from "playwright";
const BASE = process.env.BASE ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };

await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); localStorage.setItem("ohmydaw-dev-engine", "new"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file|project)/);
await p.waitForTimeout(800);
await ctx.addInitScript(() => {
  const SR = 48000;
  const log = (window.__calls = []);
  let playing = false, frame = 0, t0 = 0, start = 0, rec = null, loop = null, laps = 0;
  window.__rec = { startFrame: 48000, frames: 400000 };
  const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0,
    unregisterCallback: () => {},
    convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      if (!/^engine_(status|status_bin|midi_activity|capture_peaks)$/.test(cmd)) log.push([cmd, args && !(args instanceof Uint8Array) ? JSON.parse(JSON.stringify(args)) : null]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_ensure": case "engine_start": return info;
        case "engine_devices": case "engine_missing_samples": case "engine_midi_ports": case "engine_midi_outputs": return [];
        case "engine_record_start": rec = "takes/take-1"; return rec;
        case "engine_play_range": playing = true; t0 = performance.now(); start = frame = args.start; loop = args.loopStart != null ? [args.loopStart, args.loopEnd] : null; laps = 0; return null;
        case "engine_stop": case "engine_record_stop": {
          playing = false;
          if (!rec) return null;
          const r = { path: rec, sampleRate: SR, channels: [0], alignedBy: "clock", startClock: null, startPosition: 0, framesExpected: 0, framesLost: 0, ...window.__rec };
          rec = null;
          return r;
        }
        case "engine_take_from_recording": {
          // Een wav van de gevraagde lengte (stil), zodat de take opgeslagen kan worden.
          const n = Math.max(1, args.to - args.from), buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
          const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
          w(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 1, true);
          v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true); w(36, "data"); v.setUint32(40, n * 4, true);
          return buf;
        }
        case "engine_status_bin": return null;
        case "engine_status": {
          if (playing) {
            // Een lus: de plek springt terug, de rondes tellen op (zoals de motor).
            const u = start + Math.round(((performance.now() - t0) / 1000) * SR);
            if (loop && u >= loop[0]) { const L = loop[1] - loop[0]; laps = Math.floor((u - loop[0]) / L); frame = loop[0] + ((u - loop[0]) % L); }
            else frame = u;
          }
          return { playing, frame, position: { bar: 0, beat: 0, fraction: 0 }, recording: !!rec, laps, peaks: [0, 0], trackPeaks: [[0, 0]], masterPeaks: [0, 0], outputLatencyMs: null, inputLatencyMs: null, dropouts: 0, sampleRate: SR };
        }
        default: return null;
      }
    },
  };
});
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(2000);
const calls = (cmd) => p.evaluate((c) => window.__calls.filter((x) => x[0] === c).map((x) => x[1]), cmd);
const project = () => p.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open("makemusic"); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const all = await new Promise((res) => { const q = db.transaction("projects").objectStore("projects").getAll(); q.onsuccess = () => res(q.result); });
  return all.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.data;
});

// Spoor scherp, selectie maat 2 (index 1) in de bovenste helft van de baan, dan auto punch uit de selectie.
const head = p.locator(".lane.trk[data-track]").first();
const trackId = await head.getAttribute("data-track");
await head.locator(".b.rec").click();
await p.waitForTimeout(500);
const tl = await p.locator(".lane.trk[data-track] > .tl").first().boundingBox();
const bw = 72; // standaard zoom (zie rangedup.mjs)
await p.mouse.move(tl.x + bw * 1.02, tl.y + 6);
await p.mouse.down();
await p.mouse.move(tl.x + bw * 1.5, tl.y + 6, { steps: 4 });
await p.mouse.move(tl.x + bw * 1.98, tl.y + 6, { steps: 4 });
await p.mouse.up();
await p.waitForTimeout(300);
await p.keyboard.press("Meta+Alt+u");
await p.waitForTimeout(600);
ok("punch-balk op de liniaal", (await p.locator(".punchbar.on").count()) >= 1);
const pb = await p.locator(".punchbar").first().boundingBox();
ok("balk ligt op maat 2", !!pb && Math.abs(pb.x - (tl.x + bw)) < 3 && Math.abs(pb.width - bw) < 3, JSON.stringify({ pb, bw }));

// Auto input monitoring aan (rechtsklik op opnemen): het scherpe spoor luistert mee met auto.
await p.locator(".tools .b.rec, .transport .b.rec").first().click({ button: "right" });
if (process.env.DEVLOG) {
  const m = await p.locator(".ctxmenu").first().boundingBox();
  await p.locator(".ctxmenu button", { hasText: "Auto input monitoring" }).hover();
  await p.screenshot({ path: "public/devlog/auto-input.jpg", type: "jpeg", quality: 85, clip: { x: Math.max(0, m.x - 40), y: Math.max(0, m.y - 40), width: m.width + 80, height: m.height + 80 } });
}
await p.locator(".ctxmenu button", { hasText: "Auto input monitoring" }).click();
await p.waitForTimeout(300);
if (await p.locator(".ctxmenu").count()) await p.keyboard.press("Escape");
await p.waitForTimeout(600);
const mon = (await calls("engine_set_monitors")).at(-1);
ok("auto input: scherp spoor luistert mee met auto", mon?.list?.length === 1 && mon.list[0].auto === true, JSON.stringify(mon));

// Opnemen: de motor speelt vanaf het bereik (geen pre-roll), neemt op en stopt na het punch-out-punt.
await p.locator(".tools .b.rec, .transport .b.rec").first().click();
await p.waitForTimeout(1200);
ok("opname gestart", (await calls("engine_record_start")).length === 1);
await p.locator(".tools .b.stop, .transport .b.stop, .tools .b.play, .transport .b.play").first().click().catch(() => {});
await p.keyboard.press("Space");
await p.waitForTimeout(2500);
// Opname begon 1 s na het begin (startFrame 48000): de take is het hele bestand, de region begint op het punch-in-punt
// erin en is precies een maat.
const tk = (await calls("engine_take_from_recording")).at(-1);
ok("take uit de hele opname", !!tk && tk.from === 0 && tk.to === 400000, JSON.stringify(tk));
let d = await project();
const bpm = d?.bpm, barF = Math.round((240 / bpm) * 48000);
const pr = (await calls("engine_play_range")).at(-1);
const gate = (await calls("engine_monitor_gate")).at(-1);
ok("auto input: venster maat 2 tot 3", !!gate && gate.from === barF && gate.to === Math.round((480 / bpm) * 48000) && !gate.closed, JSON.stringify(gate));
ok("afspelen vanaf maat 2 tot maat 3", !!pr && pr.start === barF && pr.end === Math.round((480 / bpm) * 48000), JSON.stringify({ bpm, pr }));
let rg = (d?.regions?.[trackId] ?? []).at(-1);
ok("region precies op het bereik", !!rg && Math.abs(rg.start - 1) < 1e-9 && Math.abs(rg.offset - ((240 / bpm) * 48000 - 48000) / 48000) < 1e-4 && Math.abs(rg.length - 240 / bpm) < 1e-4, JSON.stringify(rg));
ok("punch bewaard in het project", JSON.stringify(d?.studio?.punch) === JSON.stringify({ from: 1, to: 2 }) && d?.studio?.autoPunch === true, JSON.stringify(d?.studio?.punch));

if (process.env.DEVLOG) {
  const r = await p.locator(".edit").boundingBox();
  await p.screenshot({ path: "public/devlog/punch.jpg", type: "jpeg", quality: 85, clip: { x: r.x, y: r.y, width: Math.min(900, r.width), height: 260 } });
}

// Quick punch: auto punch uit, quick punch aan; Play neemt al op, twee keer opnemen zet in en uit.
await p.keyboard.press("Meta+Alt+u");
await p.keyboard.press("Meta+Shift+Space");
await p.waitForTimeout(400);
await p.evaluate(() => { window.__calls.length = 0; window.__rec = { startFrame: 0, frames: 48000 * 6 }; });
await p.keyboard.press("Enter");
await p.waitForTimeout(300);
await p.keyboard.press("Space");
await p.waitForTimeout(800);
ok("quick punch: opname bij Play", (await calls("engine_record_start")).length === 1 && (await calls("engine_play_range")).length === 1);
const recBtn = p.locator(".tools .b.rec, .transport .b.rec").first();
await recBtn.click();
await p.waitForTimeout(1000);
await recBtn.click();
await p.waitForTimeout(500);
ok("opnemen gaat niet nog eens aan", (await calls("engine_record_start")).length === 1);
const gates = await calls("engine_monitor_gate");
ok("auto input bij quick punch: dicht, open bij punch-in, weer dicht", gates.length === 3 && gates[0].closed && !gates[1].closed && gates[1].from === 0 && gates[1].to === null && gates[2].closed, JSON.stringify(gates));
await p.keyboard.press("Space");
await p.waitForTimeout(2500);
d = await project();
const all = d?.regions?.[trackId] ?? [];
rg = all.find((x) => x.takeId !== tk.take);
ok("quick punch: tweede region", all.length === 2, String(all.length));
ok("quick punch: ongeveer 1 s, handle ervoor", !!rg && rg.length > 0.8 && rg.length < 1.4 && rg.offset > 0.5 && rg.offset <= 2 + 1e-9, JSON.stringify(rg));

// Quick punch in een lus (maat 2): in op 70% van ronde 0, uit op 30% van ronde 1. Twee stukken: het eind van ronde 0 en
// het begin van ronde 1 (dat op het begin van de lus ligt).
const oldTakes = new Set((d?.regions?.[trackId] ?? []).map((x) => x.takeId));
const L = (240 / bpm) * 1000;
await p.evaluate((bf) => { window.__calls.length = 0; window.__rec = { startFrame: bf, frames: 48000 * 12 }; }, barF);
await p.mouse.move(tl.x + bw * 1.02, tl.y + 6);
await p.mouse.down();
await p.mouse.move(tl.x + bw * 1.98, tl.y + 6, { steps: 6 });
await p.mouse.up();
await p.keyboard.press("ControlOrMeta+l");
await p.waitForTimeout(400);
await p.keyboard.press("Space");
await p.waitForTimeout(L * 0.7);
await recBtn.click();
await p.waitForTimeout(L * 0.6);
await recBtn.click();
await p.waitForTimeout(300);
await p.keyboard.press("Space");
await p.waitForTimeout(2500);
const lp = (await calls("engine_play_range")).at(-1);
ok("lus: afspelen in een lus", lp?.loopStart != null, JSON.stringify(lp));
d = await project();
// Nieuw zijn de regions met een take van deze opname (de lijst is op plek gesorteerd, oude worden geknipt).
const fresh = (d?.regions?.[trackId] ?? []).filter((x) => !oldTakes.has(x.takeId));
const sorted = [...fresh].sort((x, y) => x.start - y.start);
ok("lus: twee stukken", fresh.length === 2, JSON.stringify(fresh.map((x) => [x.start, x.length, x.offset])));
ok("lus: ronde 1 begint op de lus", !!sorted[0] && Math.abs(sorted[0].start - 1) < 1e-4 && sorted[0].length > 0.25 * L / 1000 && sorted[0].length < 0.45 * L / 1000, JSON.stringify(sorted[0]));
ok("lus: ronde 0 loopt tot het eind van de lus", !!sorted[1] && sorted[1].start > 1.5 && sorted[1].start < 1.85 && Math.abs(sorted[1].start + (sorted[1].length * bpm) / 240 - 2) < 0.02, JSON.stringify(sorted[1]));

await b.close();
console.log(fails ? `${fails} FOUT` : "alles goed");
process.exit(fails ? 1 : 0);
