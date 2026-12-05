// Workspaces: rustige standaard, Voice-over, eigen workspace, dubbelklik opent inspector.
import { chromium } from "playwright";
const out = process.argv[2] ?? "/tmp";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on("pageerror", (e) => console.log("FOUT pagina", e.message));
const ok = (c, m) => console.log(c ? "OK  " : "FOUT", m);
const newProject = async () => {
  await p.goto("http://localhost:4027/studio", { waitUntil: "networkidle" });
  const nw = p.getByRole("button", { name: /new project/i }).first();
  if (await nw.count()) await nw.click().catch(() => {});
  await p.getByRole("button", { name: /create/i }).first().click();
  await p.waitForURL(/studio\/(local|file)/);
  await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await p.waitForTimeout(1800);
};
const state = () => p.evaluate(() => ({
  panels: [...document.querySelectorAll(".studio .inspector, .studio .tracklist, .studio .side")].filter((e) => e.getBoundingClientRect().width > 40).length,
  hdrRight: !!document.querySelector(".edit.hdr-right"),
  rulers: document.querySelectorAll(".rulers:not(.bottom) .lane.ruler:not(.hdpad)").length,
  bottom: !!document.querySelector(".rulers.bottom"),
  click: document.querySelector(".special-click")?.getBoundingClientRect().height ?? 0,
  master: document.querySelector(".masterlane")?.getBoundingClientRect().height ?? 0,
  grid: !!document.querySelector(".gridbtn"),
  tempo: !!document.querySelector(".tempobox"),
  loop: !!document.querySelector(".tools .b.loop"),
  names: [...document.querySelectorAll(".lane.trk[data-track]:not(.special) .nm, .lane.trk[data-track]:not(.special) .name")].map((e) => e.textContent?.trim()).filter(Boolean),
  inspector: [...document.querySelectorAll("[class*=inspector]")].some((e) => e.getBoundingClientRect().width > 100),
}));
await newProject();
let st = await state();
console.log("standaard", JSON.stringify(st));
ok(st.hdrRight, "spoorkoppen rechts");
ok(st.bottom, "tijd onderaan");
ok(st.click > 0 && st.click < 40, `Click laag (${st.click})`);
ok(st.master > 0 && st.master < 45, `Master laag (${st.master})`);
await p.screenshot({ path: `${out}/ws-default.png` });

// dubbelklik op een lege plek van een spoorkop
const head = p.locator(".lane.trk[data-track]:not(.special) .hd").first();
const box = await head.boundingBox();
await p.mouse.dblclick(box.x + box.width - 60, box.y + box.height - 8);
await p.waitForTimeout(400);
const ins1 = (await state()).inspector;
await p.mouse.dblclick(box.x + box.width - 60, box.y + box.height - 8);
await p.waitForTimeout(400);
const ins2 = (await state()).inspector;
ok(ins1 && !ins2, `dubbelklik opent (${ins1}) en sluit (${!ins2}) de inspector`);

// Voice-over vanuit Mix
await p.keyboard.press("Tab").catch(() => {});
await p.locator("button.m:has-text('View')").click();
await p.locator(".viewdrop button:has-text('Voice-over')").click();
await p.waitForTimeout(500);
await p.locator(".views button:has-text('Edit'), .views .b:has-text('Edit')").first().click().catch(() => {});
await p.waitForTimeout(500);
st = await state();
console.log("voice-over", JSON.stringify(st));
ok(!st.grid && !st.tempo && !st.loop, "raster, tempo en lus weg uit de balk");
ok(st.click === 0, "Click verborgen");
ok(st.rulers === 1 && !st.bottom, "alleen de tijd bovenaan");
await p.screenshot({ path: `${out}/ws-vo.png` });

// nieuw project in Voice-over: spoor VO
await newProject();
st = await state();
console.log("nieuw vo", JSON.stringify(st));
ok(st.names.includes("VO"), "nieuw project begint met spoor VO");
await p.screenshot({ path: `${out}/ws-vo-new.png` });

// eigen workspace bewaren
await p.locator("button.m:has-text('View')").click();
await p.locator(".viewdrop button", { hasText: /^Customize/ }).click();
await p.locator('.czwin [data-cz="workspace"]').click();
await p.locator(".czwin .cz-btns button:has-text('Save current setup as workspace')").click();
await p.locator(".asktext").fill("Mijn VO");
await p.keyboard.press("Enter");
await p.waitForTimeout(300);
await p.locator("button.m:has-text('View')").click();
ok(await p.locator(".viewdrop .wsrow:has-text('Mijn VO')").count() === 1, "eigen workspace in het menu");
await p.locator(".viewdrop .wsrow:has-text('Default')").click();
await p.waitForTimeout(500);
st = await state();
ok(st.grid && st.tempo && st.rulers === 1 && st.bottom, "terug naar Default: balk compleet, bars boven, tijd onder");
await b.close();
