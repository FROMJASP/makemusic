// Sample-pads (docs/sampler.md, stap 2): een wav op een pad in de drumsequencer laten vallen zet zijn sample (de naam
// komt op de pad); rechtsklik zet Decay en Choke en haalt de sample weg. Zonder geluid.
// node .qa-out/site/drumsamples.mjs [basis-url]   DEVLOG=1 maakt public/devlog/drumsamples.jpg
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://localhost:4027";
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("FOUT", e.message); });
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`); };
await p.goto(`${base}/studio`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: /new project/i }).first().click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|project)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
// De kit op het eerste spoor (via de instrumentknop; zonder knop eerst een MIDI-blok).
await p.locator(".lane.trk[data-track]:not(.special) .instbtn").first().click().catch(() => {});
await p.waitForTimeout(300);
if (!(await p.locator(".ctxmenu button", { hasText: /^Drums/ }).count())) {
  await p.keyboard.press("Escape");
  const lb = await p.locator(".lane.trk[data-track]:not(.special) > .tl").first().boundingBox();
  await p.mouse.dblclick(lb.x + 10, lb.y + lb.height - 8);
  await p.waitForTimeout(500);
  if (await p.locator(".proll").count()) await p.locator(".proll .dh button[title='Close']").click().catch(() => {});
  await p.locator(".lane.trk[data-track]:not(.special) .instbtn").first().click();
}
await p.locator(".ctxmenu button", { hasText: /^Drums/ }).click();
await p.waitForTimeout(800);
if (!(await p.locator(".drumed .pr").count())) await p.locator(".lane.trk[data-track]:not(.special) .instbtn").first().click();
await p.waitForTimeout(500);
ok("sequencer open", (await p.locator(".drumed .pr").count()) > 0);
const saved = async () => {
  await p.waitForTimeout(1500);
  const id = p.url().split("/").pop().split("?")[0];
  return p.evaluate((id) => new Promise((res) => {
    const rq = indexedDB.open("makemusic");
    rq.onsuccess = () => { const g = rq.result.transaction("projects").objectStore("projects").get(id); g.onsuccess = () => res(g.result?.data ?? null); };
  }), id);
};
// Een wav op de eerste pad (Kick).
await p.evaluate(() => {
  const sr = 48000, n = sr / 4;
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const put = (s, at) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  put("RIFF", 0); v.setUint32(4, 36 + n * 2, true); put("WAVE", 8); put("fmt ", 12); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put("data", 36); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i * 0.02) * 20000 * Math.exp(-i / 3000)), true);
  const dt = new DataTransfer();
  dt.items.add(new File([buf], "808 Kick.wav", { type: "audio/wav" }));
  const pn = document.querySelector(".drumed .pr .pn");
  pn.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
  pn.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
});
await p.waitForTimeout(2000);
ok("pad heet als de sample", (await p.locator(".drumed .pr .pn").first().innerText()) === "808 Kick", await p.locator(".drumed .pr .pn").first().innerText());
const pad0 = async () => (await saved())?.tracks?.[0]?.drums?.pads?.[0];
ok("sample in het project", !!(await pad0())?.sample?.take);
// Rechtsklik: Decay 200 ms en Choke 1.
await p.locator(".drumed .pr .pn").first().click({ button: "right" });
await p.waitForTimeout(300);
if (process.env.DEVLOG) await p.screenshot({ path: "public/devlog/drumsamples.jpg", quality: 82, clip: { x: 0, y: 380, width: 1000, height: 420 } });
await p.locator(".ctxmenu .choice", { hasText: "Decay" }).locator("button", { hasText: /^200$/ }).click();
await p.waitForTimeout(200);
await p.locator(".drumed .pr .pn").first().click({ button: "right" });
await p.waitForTimeout(300);
await p.locator(".ctxmenu .choice", { hasText: "Choke" }).locator("button", { hasText: /^1$/ }).click();
const pd = await pad0();
ok("decay en choke", pd?.decay === 200 && pd?.choke === 1, JSON.stringify(pd));
await p.locator(".drumed .pr .pn").first().click({ button: "right" });
await p.waitForTimeout(300);
await p.locator(".ctxmenu button", { hasText: "Remove sample" }).click();
const pr = await pad0();
ok("sample weg", !pr?.sample && (await p.locator(".drumed .pr .pn").first().innerText()) === "Kick", JSON.stringify(pr));
ok("geen fouten", errors.length === 0, errors.join(" | "));
await b.close();
console.log(fails ? `\n${fails} FOUT` : "\nalles OK");
process.exit(fails ? 1 : 0);
