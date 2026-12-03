// Achtergrond voor het ontwerpbord van de browser: de studio met een paar sporen en takes.
import { chromium } from "playwright";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const out = process.argv[2];
const wav = (sec, f, am) => {
  const SR = 44100, n = SR * sec, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / SR; const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * am * t); b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * f * t) * 14000 * env * (0.6 + 0.4 * Math.random())), 44 + i * 2); }
  return b;
};
const dir = mkdtempSync(join(tmpdir(), "bb-"));
writeFileSync(join(dir, "Guitar take.wav"), wav(14, 196, 1.3)); writeFileSync(join(dir, "Vox.wav"), wav(10, 330, 0.7));
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: Number(process.argv[3] ?? 1440), height: 900 } });
await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
const nw = p.getByRole("button", { name: /new project/i }).first();
if (await nw.count()) await nw.click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
await p.locator('input[type="file"][accept^="audio"]').first().setInputFiles([join(dir, "Guitar take.wav"), join(dir, "Vox.wav")]);
await p.waitForTimeout(3500);
await p.mouse.click(900, 600);
await p.waitForTimeout(500);
await p.screenshot({ path: out });
await b.close();
