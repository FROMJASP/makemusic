// MIDI learn, MCU en Setup headless, met een nagebootste motor die MIDI-berichten aanlevert
// (docs/midi.md, "Bediening"). Leren in Edit en in Mix, een noot op Play, CC 7 op een fader met
// pickup en automation-modus, MMC, een Mackie Control (display, fader, mute en het lampje terug),
// en de apparaten met lampjes in Setup > Audio.
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };

await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); localStorage.removeItem("ohmydaw-midimap"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file|project)/);
await p.waitForTimeout(800);
await ctx.addInitScript(() => {
  const SR = 48000;
  const log = (window.__calls = []);
  const q = (window.__midiQ = []);
  let act = [0, 0];
  window.__midi = (port, bytes) => { q.push({ port, bytes: [bytes[0], bytes[1] ?? 0, bytes[2] ?? 0], ms: performance.now() }); act[port]++; };
  let playing = false, frame = 0, t0 = 0;
  const info = { sampleRate: SR, bufferFrames: 256, inputChannels: 2, outputChannels: 2, inputName: "Fake", outputName: "Fake" };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => 0,
    unregisterCallback: () => {},
    convertFileSrc: (x) => x,
    invoke: async (cmd, args) => {
      if (!/^engine_(status|midi_activity|status_bin|midi_poll|midi_ports|midi_outputs)$/.test(cmd)) log.push([cmd, args && !(args instanceof Uint8Array) ? JSON.parse(JSON.stringify(args)) : null]);
      switch (cmd) {
        case "plugin:app|version": return "0.14.0";
        case "engine_ensure": case "engine_start": return info;
        case "engine_devices": return [];
        case "engine_missing_samples": return [];
        case "engine_midi_ports": return [{ name: "nanoKONTROL2", open: true, id: 0, activity: act[0] }, { name: "X-Touch", open: true, id: 1, activity: act[1] }];
        case "engine_midi_outputs": return [{ name: "X-Touch", open: true, activity: log.filter((x) => x[0] === "engine_midi_send").length }, { name: "Synth", open: true, activity: 0 }];
        case "engine_midi_poll": return { events: q.splice(0), dropped: 0, clocks: [], mtc: [] };
        case "engine_midi_send": return true;
        case "engine_play_range": playing = true; t0 = performance.now(); frame = args.start; return null;
        case "engine_stop": playing = false; return null;
        case "engine_status_bin": return null;
        case "engine_status": {
          if (playing) frame = Math.round(((performance.now() - t0) / 1000) * SR);
          return { playing, frame, position: { bar: 0, beat: 0, fraction: 0 }, recording: false, peaks: [0, 0], trackPeaks: [[0, 0]], masterPeaks: [0, 0], outputLatencyMs: null, inputLatencyMs: null, dropouts: 0, laps: 0 };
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
const midi = (port, bytes) => p.evaluate(([a, c]) => window.__midi(a, c), [port, bytes]);
const map = () => p.evaluate(() => JSON.parse(localStorage.getItem("ohmydaw-midimap") ?? "null"));
const strip0 = () => p.evaluate(() => window.__midiHost()?.strips()[0]);

// De mapping-stand, dan MIDI.
await p.keyboard.press("ControlOrMeta+K");
await p.waitForTimeout(300);
await p.locator(".mapbar .mapmode .b", { hasText: "MIDI" }).click();
await p.waitForTimeout(300);
ok("MIDI-stand", await p.evaluate(() => document.documentElement.classList.contains("midimap")));

// Play leren met een noot.
await p.locator('[data-cmd="play"]').first().click();
await p.waitForTimeout(200);
ok("luistert", (await p.locator(".mapbar .msg.live").count()) === 1, await p.locator(".mapbar").innerText());
await midi(0, [0x90, 36, 100]);
await p.waitForTimeout(300);
let m = await map();
const playB = m?.sets[0].bindings.find((x) => x.target.type === "cmd");
ok("noot geleerd op Play", playB?.target.cmd === "play" && playB?.src.kind === "note" && playB?.src.note === 36 && playB?.port === "nanoKONTROL2", JSON.stringify(playB));
await p.waitForTimeout(300);
const badge = await p.locator(".hkbadges.midi .hkb", { hasText: "C1" }).count();
ok("label C1 bij Play", badge >= 1);

// De fader van het eerste spoor leren: aanraken met de muis.
const fader = p.locator('.lane.trk[data-track] [data-midi$="|volume"]').first();
const fb = await fader.boundingBox();
ok("spoorkop heeft een fader", !!fb);
if (fb) {
  await p.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await p.mouse.down();
  await p.mouse.up();
}
await p.waitForTimeout(200);
await midi(0, [0xb0, 7, 10]);
await midi(0, [0xb0, 7, 11]);
await midi(0, [0xb0, 7, 13]);
await p.waitForTimeout(400);
m = await map();
const volB = m?.sets[0].bindings.find((x) => x.target.type === "param");
ok("CC 7 op de fader van spoor 1, absoluut", volB?.src.cc === 7 && volB?.target.param.scope === "pos" && volB?.target.param.pos === 0 && volB?.target.param.key === "volume" && volB?.mode === "abs", JSON.stringify(volB));
await p.screenshot({ path: ".qa-out/site/midilearn-map.png" });
// Een draaiknop zonder eind op de pan leren in Mix: modus wordt vanzelf relatief.
await p.locator(".mapbar .b", { hasText: "Done" }).click();
await p.keyboard.press("Tab");
await p.waitForTimeout(600);
await p.keyboard.press("ControlOrMeta+K");
await p.waitForTimeout(200);
await p.locator(".mapbar .mapmode .b", { hasText: "MIDI" }).click();
const knob = p.locator('.mix [data-midi$="|pan"], [data-midi$="|pan"]').first();
const kb = await knob.boundingBox();
ok("Mix heeft een panknop", !!kb);
if (kb) {
  await p.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2);
  await p.mouse.down();
  await p.mouse.up();
}
await p.waitForTimeout(200);
for (const v of [1, 1, 1, 2]) await midi(0, [0xb0, 16, v]);
await p.waitForTimeout(400);
m = await map();
const panB = m?.sets[0].bindings.find((x) => x.target.type === "param" && x.target.param.key === "pan");
ok("Mix: CC 16 op pan, two's complement herkend", panB?.src.cc === 16 && panB?.mode === "rel2", JSON.stringify(panB));
await p.screenshot({ path: ".qa-out/site/midilearn-mix.png" });
await p.locator(".mapbar .b", { hasText: "Done" }).click();
await p.waitForTimeout(300);

// Gebruiken (in Mix). Pickup: de fader staat op 0 dB (~0,77); 127 neemt nog niet over, langs gaan wel.
const db0 = (await strip0()).db;
await midi(0, [0xb0, 7, 127]);
await p.waitForTimeout(250);
ok("pickup: nog niet overgenomen", (await strip0()).db === db0, `${db0} -> ${(await strip0()).db}`);
await midi(0, [0xb0, 7, 80]);
await p.waitForTimeout(250);
const db1 = (await strip0()).db;
ok("pickup: erlangs, dan overgenomen", db1 < db0 - 1, `${db0} -> ${db1}`);
await midi(0, [0xb0, 16, 1]);
await midi(0, [0xb0, 16, 1]);
await p.waitForTimeout(250);
ok("relatief: pan een stapje rechts", (await strip0()).pan > 0, String((await strip0()).pan));
await midi(0, [0x90, 36, 100]);
await p.waitForTimeout(400);
ok("noot speelt af (Play)", (await calls("engine_play_range")).length >= 1);
await midi(0, [0xf0, 6, 1]);
await p.waitForTimeout(400);
ok("MMC stop", (await calls("engine_stop")).length >= 1);
ok("noot 36 wordt ingeslikt", JSON.stringify((await calls("engine_midi_control")).at(-1)?.swallow ?? []).includes('"number":36'));

// Mackie Control op X-Touch (in Setup te kiezen; hier meteen in de opslag).
await p.evaluate(() => {
  const st = JSON.parse(localStorage.getItem("ohmydaw-midimap"));
  st.sets[0].surfaces = [{ input: "X-Touch", output: "X-Touch", protocol: "mcu" }];
  localStorage.setItem("ohmydaw-midimap", JSON.stringify(st));
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(2500);
let sent = await calls("engine_midi_send");
const lcd = sent.find((x) => x.bytes[0] === 0xf0 && x.bytes[6] === 0);
ok("MCU: display met de spoornaam", !!lcd && String.fromCharCode(...lcd.bytes.slice(7, 14)).trim().length > 0, lcd && JSON.stringify(String.fromCharCode(...lcd.bytes.slice(7, 21))));
ok("MCU: fader 1 op zijn plek", sent.some((x) => x.port === "X-Touch" && x.bytes[0] === 0xe0));
const n0 = sent.length;
await midi(1, [0x90, 0x10, 0x7f]);
await midi(1, [0x90, 0x10, 0x00]);
await p.waitForTimeout(500);
ok("MCU: mute op strook 1", (await strip0()).muted === true);
sent = (await calls("engine_midi_send")).slice(n0);
ok("MCU: mute-lampje terug", sent.some((x) => x.bytes.join() === [0x90, 0x10, 0x7f].join()), JSON.stringify(sent.slice(0, 6)));
await midi(1, [0x90, 0x68, 0x7f]);
await midi(1, [0xe0, 0, 0x40]);
await p.waitForTimeout(400);
const fdb = (await strip0()).db;
ok("MCU: fader zet het volume", fdb < -1 && fdb > -30, String(fdb));
await midi(1, [0x90, 0x68, 0]);
await midi(1, [0x90, 0x5e, 0x7f]);
await p.waitForTimeout(400);
ok("MCU: play", (await calls("engine_play_range")).length >= 1);

// Setup > Audio: apparaten met lampjes en hun rol.
await p.locator(".appbar, header").getByText("Setup", { exact: true }).first().click().catch(() => {});
await p.waitForTimeout(300);
await p.getByText(/Playback Engine|Audio/).first().click().catch(() => {});
await p.waitForTimeout(1200);
const rows = await p.locator(".mididev .mrow .mname").allInnerTexts();
ok("Setup: in- en uitgangen", rows.includes("nanoKONTROL2") && rows.includes("X-Touch") && rows.includes("Synth"), JSON.stringify(rows));
await midi(0, [0xb0, 7, 3]);
await p.waitForTimeout(350);
ok("Setup: lampje bij binnenkomst", (await p.locator(".mididev .lamp.on").count()) >= 1);
await p.screenshot({ path: ".qa-out/site/midilearn-setup.png" });

await b.close();
console.log(fails ? `${fails} FOUT` : "alles goed");
process.exit(fails ? 1 : 0);
