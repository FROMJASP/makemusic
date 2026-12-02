// Beeld voor de devlog: plaatjes en korte stille video's van de studio, headless
// tegen de dev-server (standaard :4027). Elke opname is een functie hieronder; draai
//   node scripts/devlog-media.mjs <naam> [<naam> ...]
// en het resultaat komt in public/devlog/<naam>.jpg of .mp4. Zet het daarna bij de
// regel in src/content/devlog.ts (`media`). Video's hebben geen geluid en lopen in
// een lus, dus ze gedragen zich als een gif maar zijn veel kleiner.

import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:4027";
const OUT = "public/devlog";
const VIEW = { width: 1440, height: 860 };
/** Video's sneller afspelen dan opgenomen: headless is traag, op het scherm moet het vlot. */
const SPEED = Number(process.env.SPEED ?? 2);
mkdirSync(OUT, { recursive: true });

/** Een vers project met een paar sporen, en de drum-editor dicht. */
async function project(p, { tracks = 4, drums = true } = {}) {
  await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
  await p.evaluate(() => localStorage.removeItem("ohmydaw-layout"));
  // Het formulier staat alleen open als er nog geen projecten zijn; anders eerst "New project".
  if (!(await p.getByRole("button", { name: /create/i }).count())) await p.locator(".pj-btn.primary").click();
  await p.getByRole("button", { name: /create/i }).first().click();
  await p.waitForURL(/studio\/(local|file)/);
  await p.waitForTimeout(1500);
  // Het knopje van de dev-server hoort niet in de devlog.
  await p.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  const add = async (kind) => {
    await p.locator(".side .addtr").click();
    await p.getByRole("button", { name: kind }).first().click();
    await p.waitForTimeout(150);
  };
  if (drums) await add(/Drum track/);
  for (let i = 1; i < tracks; i++) await add(/Mono track/);
  // De drum-editor die bij een nieuw drumspoor opent weer dicht.
  await p.getByRole("button", { name: /^Close$/ }).last().click({ timeout: 1500 }).catch(() => {});
  await p.mouse.click(700, 500);
  await p.waitForTimeout(300);
}

/** Een scherpe schermafdruk van een stuk van de pagina. */
async function still(name, run, clip) {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: VIEW, deviceScaleFactor: 2 });
  const area = await run(p);
  await p.screenshot({ path: join(OUT, `${name}.jpg`), type: "jpeg", quality: 84, clip: area ?? clip });
  await b.close();
  console.log(`${OUT}/${name}.jpg`);
}

/** Een korte video: `setup` loopt buiten beeld, `act` wordt opgenomen. */
async function clip(name, setup, act, area) {
  const dir = mkdtempSync(join(tmpdir(), "devlog-"));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: VIEW, recordVideo: { dir, size: VIEW } });
  const p = await ctx.newPage();
  const t0 = Date.now();
  await setup(p);
  const from = (Date.now() - t0) / 1000;
  await act(p);
  await p.waitForTimeout(600);
  const dur = (Date.now() - t0) / 1000 - from;
  await ctx.close();
  await b.close();
  const src = join(dir, readdirSync(dir).find((f) => f.endsWith(".webm")));
  const { x, y, width, height } = area;
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-ss", String(from), "-t", String(dur), "-i", src,
    "-vf", `crop=${width}:${height}:${x}:${y},setpts=PTS/${SPEED},fps=60`,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-preset", "slow", "-movflags", "+faststart", "-an",
    join(OUT, `${name}.mp4`),
  ]);
  rmSync(dir, { recursive: true, force: true });
  console.log(`${OUT}/${name}.mp4`);
}

/** Muis rustig van a naar b, zodat je in de video ziet wat er gebeurt. */
async function glide(p, from, to, ms = 700) {
  const steps = Math.max(8, Math.round(ms / 16));
  await p.mouse.move(from.x, from.y);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    await p.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
    await p.waitForTimeout(16);
  }
}

const SHOTS = {
  // 2026-12-02: de ingebouwde effecten rekent de motor live (0.24.0)
  inserts: () =>
    still("inserts", async (p) => {
      await project(p, { tracks: 4 });
      await p.locator(".views.seg .b", { hasText: "Mix" }).click();
      await p.waitForTimeout(500);
      const add = async (strip, name) => {
        const st = strip === "master" ? p.locator(".mixer .strip.master") : p.locator(".mixer .strip:not(.master)").filter({ has: p.locator(".slot.fx.add") }).nth(strip);
        await st.locator(".slot.fx.add").click();
        await p.getByRole("menuitem", { name }).click();
        await p.waitForTimeout(250);
        // Het effectvenster dat opengaat weer dicht, behalve het laatste.
        await p.locator(".fxwin button[aria-label]").last().click();
        await p.waitForTimeout(150);
      };
      await add(0, "Compressor");
      await add(1, "EQ");
      await add(1, "Compressor");
      await add(1, "Reverb");
      await add(2, "Delay");
      await add(3, "EQ");
      await add("master", "EQ");
      await add("master", "Limiter");
      // Het venster van de limiter op de master open, naast de stroken.
      await p.locator(".mixer .strip.master .slot.fx.on", { hasText: "Limiter" }).click();
      await p.waitForTimeout(400);
      await p.mouse.move(1300, 845);
      const m = await p.locator(".mixer").first().boundingBox();
      return { x: m.x, y: m.y, width: m.width, height: Math.min(m.height, 860 - m.y) };
    }),

  // 2026-12-02: automation (volume, pan, effecten)
  automation: () =>
    clip(
      "automation",
      async (p) => {
        await project(p, { tracks: 3, drums: false });
        const hd = await p.locator(".edit .lane.trk[data-track] > .hd").first().boundingBox();
        await p.mouse.click(hd.x + hd.width - 12, hd.y + hd.height - 6, { button: "right" });
        await p.locator(".ctxmenu button", { hasText: "Show automation" }).click();
        await p.waitForTimeout(300);
        await p.mouse.move(900, 600);
      },
      async (p) => {
        const box = await p.locator(".lane.trk.autolane .autobox svg").first().boundingBox();
        const pt = (bar, f) => ({ x: box.x + bar * 72, y: box.y + 5 + f * (box.height - 10) });
        let at = { x: 900, y: 600 };
        // Een paar punten: zacht beginnen, aanzwellen, terug.
        for (const [bar, f] of [[0.5, 0.75], [2, 0.22], [3.5, 0.3], [5, 0.7]]) {
          const to = pt(bar, f);
          await glide(p, at, to, 450);
          await p.mouse.click(to.x, to.y);
          await p.waitForTimeout(250);
          at = to;
        }
        // Een punt slepen.
        const grab = pt(2, 0.22);
        await glide(p, at, grab, 500);
        await p.mouse.down();
        await glide(p, grab, pt(2.5, 0.1), 700);
        await p.waitForTimeout(200);
        await p.mouse.up();
        await p.waitForTimeout(500);
        // Een andere lijn: pan.
        await p.locator(".lane.trk.autolane .autosel").first().click();
        await p.waitForTimeout(400);
        await p.locator(".selmenu [role=option]", { hasText: /^\s*Pan/ }).first().click();
        await p.waitForTimeout(300);
        at = pt(2.5, 0.1);
        for (const [bar, f] of [[1, 0.1], [3, 0.9], [5, 0.5]]) {
          const to = pt(bar, f);
          await glide(p, at, to, 450);
          await p.mouse.click(to.x, to.y);
          await p.waitForTimeout(250);
          at = to;
        }
        await p.waitForTimeout(500);
      },
      { x: 404, y: 140, width: 736, height: 320 },
    ),

  // 2026-12-01: Customize track headers
  "track-headers": () =>
    still("track-headers", async (p) => {
      await project(p);
      const hd = p.locator(".edit .lane.trk[data-track] .hd").nth(1);
      const bb = await hd.boundingBox();
      await p.mouse.click(bb.x + 200, bb.y + bb.height - 6, { button: "right" });
      await p.locator(".ctxmenu button", { hasText: "Customize track headers" }).click();
      await p.waitForTimeout(400);
      await p.locator(".thc-row", { hasText: "Input" }).first().hover();
      await p.waitForTimeout(200);
      return await p.locator(".thc").boundingBox();
    }),

  // 2026-12-01: sporen verslepen in de Tracks-lijst
  "tracks-reorder": () =>
    clip(
      "tracks-reorder",
      (p) => project(p, { tracks: 5 }),
      async (p) => {
        const rows = p.locator(".side .list > div[data-row]");
        const a = await rows.nth(4).boundingBox();
        const top = await rows.nth(0).boundingBox();
        await p.waitForTimeout(500);
        await glide(p, { x: a.x + 120, y: 300 }, { x: a.x + 60, y: a.y + 10 }, 500);
        await p.mouse.down();
        await glide(p, { x: a.x + 60, y: a.y + 10 }, { x: a.x + 60, y: top.y + 6 }, 1100);
        await p.waitForTimeout(250);
        await p.mouse.up();
        await p.waitForTimeout(900);
        const b = await rows.nth(2).boundingBox();
        const end = await rows.nth(4).boundingBox();
        await glide(p, { x: a.x + 60, y: top.y + 6 }, { x: b.x + 60, y: b.y + 10 }, 500);
        await p.mouse.down();
        await glide(p, { x: b.x + 60, y: b.y + 10 }, { x: b.x + 60, y: end.y + 14 }, 900);
        await p.waitForTimeout(250);
        await p.mouse.up();
        await p.waitForTimeout(900);
      },
      { x: 244, y: 104, width: 896, height: 460 },
    ),

  // 2026-12-01: de master onderaan
  "master-bottom": () =>
    still("master-bottom", async (p) => {
      await project(p, { tracks: 3 });
      const e = await p.locator(".edit").boundingBox();
      return { x: e.x, y: e.y, width: e.width, height: e.height };
    }),

  // 2026-12-01: faders met een verchroomde kap
  faders: () =>
    still("faders", async (p) => {
      await project(p, { tracks: 4 });
      await p.locator(".views.seg .b", { hasText: "Mix" }).click();
      await p.waitForTimeout(500);
      // Een paar faders op een andere stand, zoals in een echte mix.
      const fs = p.locator(".mixer .sec.fd .mfader");
      const n = await fs.count();
      for (let i = 0; i < n; i++) {
        const b = await fs.nth(i).boundingBox();
        await p.mouse.move(b.x + 8, b.y + b.height * 0.42);
        await p.mouse.wheel(0, [600, -900, 1400, -400, 800, 0][i % 6]);
      }
      await p.mouse.move(1300, 840);
      await p.waitForTimeout(200);
      // Tot en met het laatste spoor, zonder het lege stuk voor de master.
      const m = await p.locator(".mixer").first().boundingBox();
      const last = await fs.nth(n - 2).boundingBox();
      return { x: m.x, y: m.y + m.height * 0.36, width: last.x + last.width + 70 - m.x, height: m.height * 0.64 };
    }),

  // Voorpagina: de studio naar je hand zetten (panelen slepen, koppen rechts, breedte).
  layout: async () => {
    await clip(
      "layout",
      (p) => project(p, { tracks: 4 }),
      async (p) => {
        await p.waitForTimeout(700);
        // Tracks naar rechts slepen aan zijn kop.
        const ph = await p.locator(".side .ph .pt").boundingBox();
        await glide(p, { x: 700, y: 400 }, { x: ph.x + 20, y: ph.y + 8 }, 500);
        await p.mouse.down();
        await glide(p, { x: ph.x + 20, y: ph.y + 8 }, { x: 1395, y: 300 }, 1300);
        await p.waitForTimeout(200);
        await p.mouse.up();
        await p.waitForTimeout(900);
        // De spoorkoppen rechts, via View.
        const view = p.locator(".appbar button", { hasText: /^View$/ }).first();
        const vb = await view.boundingBox();
        await glide(p, { x: 1300, y: 300 }, { x: vb.x + vb.width / 2, y: vb.y + vb.height / 2 }, 600);
        await view.click();
        await p.waitForTimeout(500);
        const item = p.locator(".viewdrop button", { hasText: /headers on the right/i }).first();
        const ib = await item.boundingBox();
        await glide(p, { x: vb.x + 20, y: vb.y + 10 }, { x: ib.x + 60, y: ib.y + ib.height / 2 }, 500);
        await item.click();
        await p.waitForTimeout(1100);
        // Het Tracks-paneel breder slepen.
        const pr = await p.locator('[data-panel="tracks"] > .pres').boundingBox();
        await glide(p, { x: ib.x + 60, y: ib.y + 10 }, { x: pr.x + 3, y: 420 }, 600);
        await p.mouse.down();
        await glide(p, { x: pr.x + 3, y: 420 }, { x: pr.x - 110, y: 420 }, 900);
        await p.mouse.up();
        await p.waitForTimeout(800);
        // De inspector weg.
        const x = p.locator('[data-panel="inspector"] .hidep, [data-panel="inspector"] button[title*="Hide" i]').first();
        const xb = await x.boundingBox().catch(() => null);
        if (xb) {
          await glide(p, { x: pr.x - 110, y: 420 }, { x: xb.x + xb.width / 2, y: xb.y + xb.height / 2 }, 700);
          await x.click();
          await p.waitForTimeout(1200);
        }
        await p.mouse.move(900, 700);
        await p.screenshot({ path: join(OUT, "layout.jpg"), type: "jpeg", quality: 82 });
      },
      { x: 0, y: 0, width: 1440, height: 860 },
    );
  },

  // 2026-12-02: tape-stand (varispeed)
  tape: () =>
    clip(
      "tape",
      async (p) => {
        await project(p, { tracks: 1, drums: false });
        // Twee maten op 80 bpm met een tik op elke tel, zodat je ziet dat ze op het raster blijven.
        const SR = 48000, bpm = 80, beat = 60 / bpm, n = Math.round(SR * beat * 8);
        const wav = Buffer.alloc(44 + n * 2);
        wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVE", 8); wav.write("fmt ", 12);
        wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24);
        wav.writeUInt32LE(SR * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
        for (let i = 0; i < n; i++) {
          const t = (i / SR) % beat;
          const v = Math.exp(-t * 9) * Math.sin(2 * Math.PI * 196 * (i / SR)) * ((i / SR / beat) % 4 < 1 ? 0.9 : 0.55);
          wav.writeInt16LE(Math.round(v * 32000), 44 + i * 2);
        }
        const file = join(mkdtempSync(join(tmpdir(), "devlog-tape-")), "Riff.wav");
        writeFileSync(file, wav);
        await p.locator(".lcdbox .v.click.tempo").click();
        await p.locator(".lcdbox input.v.edit.tempo").fill(String(bpm));
        await p.keyboard.press("Enter");
        await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(file);
        await p.waitForSelector(".clip.rg");
        await p.mouse.click(1000, 600);
        await p.waitForTimeout(1200);
      },
      async (p) => {
        const tempo = p.locator(".lcdbox .v.click.tempo");
        const tb = await tempo.boundingBox();
        const at = { x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 };
        await glide(p, { x: 700, y: 300 }, at, 600);
        await tempo.click({ button: "right" });
        await p.waitForTimeout(900);
        const item = p.locator(".ctxmenu button", { hasText: "Tape mode" });
        const ib = await item.boundingBox();
        await glide(p, at, { x: ib.x + 60, y: ib.y + ib.height / 2 }, 400);
        await item.click();
        await p.waitForTimeout(700);
        // Tempo omhoog slepen: de opname blijft op zijn maten en speelt sneller (en hoger).
        await glide(p, { x: ib.x + 60, y: ib.y + 10 }, at, 400);
        await p.mouse.down();
        await glide(p, at, { x: at.x, y: at.y - 120 }, 1500);
        await p.mouse.up();
        await p.waitForTimeout(700);
        await p.mouse.down();
        await glide(p, at, { x: at.x, y: at.y + 60 }, 1200);
        await p.mouse.up();
        await p.mouse.move(900, 600);
        await p.waitForTimeout(900);
      },
      { x: 0, y: 30, width: 1140, height: 240 },
    ),

  // 2026-12-01: Edit | Mix
  "edit-mix": () =>
    still("edit-mix", async (p) => {
      await project(p, { tracks: 2, drums: false });
      await p.locator(".views.seg").click({ button: "right" });
      await p.waitForTimeout(200);
      const v = await p.locator(".views.seg").boundingBox();
      const m = await p.locator(".ctxmenu").boundingBox();
      const x = Math.min(v.x, m.x) - 16;
      return { x, y: 0, width: Math.min(VIEW.width, Math.max(v.x + v.width, m.x + m.width) + 16) - x, height: m.y + m.height + 16 };
    }),
};

const names = process.argv.slice(2);
if (!names.length) {
  console.log(`Kies: ${Object.keys(SHOTS).join(", ")}`);
  process.exit(1);
}
for (const n of names) {
  if (!SHOTS[n]) throw new Error(`Onbekend: ${n}`);
  await SHOTS[n]();
}
