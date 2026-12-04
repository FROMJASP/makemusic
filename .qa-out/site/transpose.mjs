// Regions stap 9a (docs/regions-ux.md): transponeren per stuk. Alt+Up/Down (Shift: octaaf) op een region zet zijn
// pitch, op een MIDI-blok schuiven de noten; het veld Transpose in Spot (inspector) zet een waarde. Zonder geluid.
// node .qa-out/site/transpose.mjs [basis-url]   (DEVLOG=1 maakt public/devlog/transpose.jpg)
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const BASE = process.argv[2] ?? "http://localhost:4027";
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
const SR = 44100, n = SR * 8, w = Buffer.alloc(44 + n * 2);
w.write("RIFF", 0); w.writeUInt32LE(36 + n * 2, 4); w.write("WAVE", 8); w.write("fmt ", 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
w.writeUInt32LE(SR, 24); w.writeUInt32LE(SR * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write("data", 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / SR) * 9000), 44 + i * 2);
const f = join(mkdtempSync(join(tmpdir(), "te-")), "Take.wav"); writeFileSync(f, w);
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
await p.goto(`${BASE}/studio`, { waitUntil: "networkidle" });
await p.evaluate(() => { localStorage.removeItem("ohmydaw-layout"); localStorage.removeItem("makemusic-hotkeys-v1"); });
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
const mod = process.platform === "darwin" ? "Meta" : "Control";
const settle = () => p.waitForTimeout(400);
const head = (i) => p.locator(".lane.trk[data-track]:not(.special):not(.autolane) .hd").nth(i);
await head(0).click();
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles(f);
await p.waitForTimeout(2500);
const lane = (i) => p.locator(".lane.trk[data-track]:not(.special):not(.autolane) > .tl").nth(i);
const rgs = () => lane(0).locator(".clip.rg");
const L = await lane(0).boundingBox();
const r0 = await rgs().first().boundingBox();
const bpm = await p.evaluate(() => Number(document.querySelector(".tempobox")?.textContent?.match(/\d+(\.\d+)?/)?.[0] ?? 120));
const barW = r0.width / ((8 * bpm) / 240);
const len = Math.round(((8 * bpm) / 240) * 100) / 100;
const geo = async (loc) => (await loc.evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().x, e.getBoundingClientRect().width]))).map(([x, wd]) => [Math.round(((x - L.x) / barW) * 100) / 100, Math.round((wd / barW) * 100) / 100]).sort((a, b) => a[0] - b[0]);
// Het project zoals het bewaard is (lokaal, IndexedDB), na het opslaan.
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};
const bars = (d) => d.sections.reduce((s, x) => s + x.bars.length, 0);
const select = async (a, z) => {
  const r = await rgs().first().boundingBox();
  await p.mouse.move(L.x + barW * a + 2, r.y + r.height * 0.3);
  await p.mouse.down();
  await p.mouse.move(L.x + barW * z - 2, r.y + r.height * 0.3, { steps: 8 });
  await p.mouse.up();
  await settle();
};

const pickR = async () => { const c = await rgs().first().boundingBox(); await p.mouse.click(c.x + 30, c.y + c.height - 8); await settle(); };
const pitchOf = async () => { const d = await saved(); return Object.values(d.regions ?? {}).flat()[0]?.pitch ?? 0; };
await pickR();
await p.keyboard.press("Alt+ArrowUp");
await settle();
await p.keyboard.press("Alt+ArrowUp");
await settle();
ok("twee keer omhoog", (await pitchOf()) === 2, String(await pitchOf()));
await p.keyboard.press("Alt+Shift+ArrowDown");
await settle();
ok("octaaf omlaag", (await pitchOf()) === -10, String(await pitchOf()));
await p.keyboard.press(`${mod}+z`);
await settle();
ok("undo een stap", (await pitchOf()) === 2, String(await pitchOf()));
// Spot: de inspector open, het veld Transpose typen.
await p.keyboard.press("i");
await settle();
const field = p.locator('input[data-spot="pitch"]');
ok("Spot toont +2", (await field.inputValue()) === "+2", await field.inputValue());
await field.click();
await field.fill("-5");
await p.keyboard.press("Enter");
await settle();
ok("Spot zet -5", (await pitchOf()) === -5, String(await pitchOf()));
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/transpose.jpg", quality: 80, clip: { x: 0, y: 0, width: 1440, height: 420 } });
// MIDI-blok: een noot erin via de piano roll is omslachtig; zet hem in de opgeslagen data en herlaad.
await p.keyboard.press("i");
await head(0).click();
await p.keyboard.press(`${mod}+Shift+n`);
await settle();
const L1 = await lane(1).boundingBox();
await p.mouse.dblclick(L1.x + barW * 3 + 10, L1.y + L1.height - 8);
await p.waitForTimeout(600);
// Klik in de piano roll op een rij zet een noot.
// Klik midden in het zichtbare deel van de piano roll zet een noot (het raster zelf is langer dan het vak).
const vis = await p.locator(".proll .prbody").first().boundingBox();
const gx = (await p.locator(".proll .prgrid").first().boundingBox()).x;
await p.mouse.click(gx + 40, vis.y + vis.height / 2);
await settle();
await p.getByRole("button", { name: "×", exact: true }).last().click().catch(() => {});
await settle();
const notes = async () => { const d = await saved(); return Object.values(d.midiClips ?? {}).flat().flatMap((c) => c.notes.map((n) => n.pitch)); };
const n0 = await notes();
const mc = lane(1).locator(".clip.mc").first();
const mb = await mc.boundingBox();
await p.mouse.click(mb.x + 20, mb.y + mb.height - 6);
await settle();
await p.keyboard.press("Alt+ArrowUp");
await settle();
const n1 = await notes();
ok("MIDI-blok een halve toon omhoog", n0.length > 0 && n1.length === n0.length && n1.every((v, i) => v === n0[i] + 1), `${JSON.stringify(n0)} -> ${JSON.stringify(n1)}`);
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
