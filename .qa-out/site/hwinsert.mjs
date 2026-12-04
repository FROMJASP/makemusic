// Hardware-insert (docs/hwinsert.md), headless met een nagebootste motor: staat in het insertmenu van de app, het venster
// kiest uit- en ingang van de kaart (4 kanalen), Ping meet de rondgang (480 monsters bij 48 kHz = 10 ms) en zet hem als
// latency, geen signaal laat de waarde staan, en de motor krijgt de insert met al zijn parameters bij Play.
// node .qa-out/site/hwinsert.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/hwinsert.jpg)
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => {
  const SR = 48000;
  window.__calls = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  let count = 0n;
  let t0 = 0;
  // Wat de motor aftakt: 100 Hz, 1 kHz en 6 kHz, plus een beetje ruis.
  const scope = (targets, frames) => {
    const n = targets.length;
    const buf = new ArrayBuffer(4 + n * (8 + frames * 8));
    const v = new DataView(buf);
    v.setUint32(0, SR, true);
    count += BigInt(frames);
    for (let k = 0; k < n; k++) {
      const at = 4 + k * (8 + frames * 8);
      v.setBigUint64(at, count, true);
      const l = new Float32Array(buf, at + 8, frames);
      const r = new Float32Array(buf, at + 8 + frames * 4, frames);
      for (let i = 0; i < frames; i++) {
        const t = (t0 + i) / SR;
        const s = 0.3 * Math.sin(2 * Math.PI * 100 * t) + 0.1 * Math.sin(2 * Math.PI * 1000 * t) + 0.03 * Math.sin(2 * Math.PI * 6000 * t) + (Math.random() - 0.5) * 0.002;
        l[i] = s;
        r[i] = s * 0.9;
      }
    }
    t0 += frames;
    return buf;
  };
  window.__TAURI_INTERNALS__ = {
    plugins: { event: { unregisterListener: () => {} } }, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0, unregisterListener: () => {}, unregisterCallback: () => {}, convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 4, outputChannels: 4, inputName: "Fake", outputName: "Fake" };
      if (cmd.startsWith("engine_")) window.__calls.push([cmd, args]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_start": case "engine_ensure": return info;
        case "engine_scope": return scope(args.targets, args.frames);
        case "engine_hw_ping": window.__pings = (window.__pings ?? 0) + 1; window.__polls = 0; return null;
        case "engine_hw_ping_result": return ++window.__polls < 3 ? null : window.__pings === 1 ? { frames: 480, level: 0.25, sampleRate: SR } : { frames: 9, level: 0, sampleRate: SR };
        case "engine_set_arrangement": window.__specs = [...(window.__specs ?? []), args.spec]; return null;
        case "engine_missing_samples": return [];
        case "engine_status_bin": throw new Error("command not found");
        case "engine_capture_peaks": return { sampleRate: SR, hop: 480, total: 0, oldest: 0, first: 0, peaks: [], channels: [], keepSeconds: 0 };
        case "engine_status": return { playing: false, frame: 0, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [], masterPeaks: [0, 0], outputLatencyMs: 0, inputLatencyMs: 0, dropouts: 0, bufferFrames: 256, laps: 0 };
        case "engine_devices": return [{ id: "coreaudio:x", host: "CoreAudio", name: "Fake", inputChannels: 2, outputChannels: 2, sampleRates: [48000], bufferMin: 15, bufferMax: 4096, defaultInput: true, defaultOutput: true }];
        default: return null;
      }
    },
  };
});
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
const settle = (ms = 400) => p.waitForTimeout(ms);
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
// Alleen in de app (de motor): de schakelaar voor tests doet alsof de motor nieuw is.
await p.evaluate(() => localStorage.setItem("ohmydaw-dev-engine", "new"));
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await settle(2000);
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};
await p.locator(".views.seg .b", { hasText: "Mix" }).first().click();
await settle(600);
const master = p.locator(".mixer .strip.master");
await master.locator(".slot.fx.add").first().click();
const item = p.locator(".ctxmenu button", { hasText: /^Hardware insert/ }).first();
ok("Hardware insert in het insertmenu", (await item.count()) === 1);
await item.click();
await settle(600);
const win = p.locator(".fxwin").last();
ok("venster open", (await win.count()) === 1 && /Hardware insert/.test(await win.innerText()));
let ins = (await saved()).mix?.masterInserts ?? [];
ok("standaardwaarden", JSON.stringify(ins.map((e) => [e.type, e.params])) === JSON.stringify([["hwinsert", { out: 2, in: 0, stereo: 1, send: 0, ret: 0, latency: 0 }]]), JSON.stringify(ins));
const sels = win.locator(".fxhw .osel .sv");
ok("uit 3-4, in 1-2", JSON.stringify(await sels.allInnerTexts()) === JSON.stringify(["3-4", "1-2"]), JSON.stringify(await sels.allInnerTexts()));
ok("twee schuiven: Send en Return", (await win.locator("input[type=range]").count()) === 2 && /Send/.test(await win.innerText()) && /Return/.test(await win.innerText()));
// Uitgang kiezen: de kaart heeft 4 kanalen, stereo dus 1-2 en 3-4.
await win.locator(".fxhw .osel").first().click();
const opts = await p.locator(".selmenu [role=option]").allInnerTexts();
ok("uitgangen 1-2 en 3-4", JSON.stringify(opts.map((t) => t.replace(/^✓/, "").trim())) === JSON.stringify(["1-2", "3-4"]), JSON.stringify(opts));
await p.locator(".selmenu [role=option]", { hasText: "1-2" }).click();
await settle();
ins = (await saved()).mix?.masterInserts ?? [];
ok("uitgang 1-2 bewaard", ins[0]?.params.out === 0, String(ins[0]?.params.out));
// Ping: 480 monsters bij 48 kHz is 10 ms, terug op 0,25 is -12 dB.
await win.locator(".fxhwping .b").click();
await settle(1200);
const calls = await p.evaluate(() => window.__calls.filter(([c]) => c === "engine_hw_ping").map(([, a]) => a));
ok("ping naar uit 1, in 1", JSON.stringify(calls) === JSON.stringify([{ out: 0, input: 0 }]), JSON.stringify(calls));
let text = (await win.locator(".fxhwping").innerText()).replace(/\s+/g, " ");
ok("10.00 ms en -12 dB", /10\.00 ms/.test(text) && /-12 dB/.test(text), text);
ins = (await saved()).mix?.masterInserts ?? [];
ok("latency bewaard", ins[0]?.params.latency === 10, String(ins[0]?.params.latency));
if (process.env.DEVLOG) {
  await p.mouse.move(10, 10);
  const wb = await win.boundingBox();
  await p.screenshot({ path: "public/devlog/hwinsert.jpg", quality: 82, clip: { x: wb.x - 20, y: wb.y - 20, width: wb.width + 40, height: wb.height + 40 } });
}
// Tweede meting zonder signaal: melding, de oude waarde blijft.
await win.locator(".fxhwping .b").click();
await settle(1200);
text = (await win.locator(".fxhwping").innerText()).replace(/\s+/g, " ");
ok("geen signaal, 10 ms blijft", /No signal/.test(text) && /10\.00 ms/.test(text), text);
// Mono: elk kanaal apart.
await win.locator(".fxhw .b", { hasText: "Stereo" }).click();
await settle();
await win.locator(".fxhw .osel").nth(1).click();
const mono = await p.locator(".selmenu [role=option]").allInnerTexts();
ok("mono: ingangen 1 tot 4", JSON.stringify(mono.map((t) => t.replace(/^✓/, "").trim())) === JSON.stringify(["1", "2", "3", "4"]), JSON.stringify(mono));
await p.keyboard.press("Escape");
ins = (await saved()).mix?.masterInserts ?? [];
ok("stereo uit bewaard", ins[0]?.params.stereo === 0);
await win.locator(".wt button[aria-label]").last().click().catch(() => {});
// Play: de motor krijgt de insert met alle parameters.
await p.locator(".views.seg .b", { hasText: "Edit" }).first().click().catch(() => {});
await settle(400);
await p.keyboard.press("Space");
await settle(1500);
await p.keyboard.press("Space");
const fx = await p.evaluate(() => (window.__specs ?? []).at(-1)?.masterInserts ?? null);
ok("motor krijgt de insert", JSON.stringify(fx?.map((f) => [f.type, f.params])) === JSON.stringify([["hwinsert", { out: 0, in: 0, stereo: 0, send: 0, ret: 0, latency: 10 }]]), JSON.stringify(fx));
await b.close();
console.log(fails ? `\n${fails} fout(en)` : "\nHardware-insert: alles goed");
process.exit(fails ? 1 : 0);
