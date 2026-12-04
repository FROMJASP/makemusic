// Notes-paneel en emoji overal (docs/notes.md): tonen via View, typen, Markdown-sneltoetsen, het
// /-menu, `:naam` en de emoji-kiezer, plakken uit Word en pdf, blokken aan een plek met de
// teleprompter, bewaren en herladen, undo, emoji in een spoornaam, en alles ook in Mix.
//   node .qa-out/site/notes.mjs [uitmap]   (BASE= voor een andere server)
import { chromium } from "playwright";
const out = process.argv[2] ?? "/tmp";
let fails = 0;
const ok = (c, m) => { console.log(c ? "OK  " : "FOUT", m); if (!c) fails++; };
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const MOD = process.platform === "darwin" ? "Meta" : "Control";
await p.goto(`${process.env.BASE ?? "http://localhost:4027"}/studio`, { waitUntil: "networkidle" });
const nw = p.getByRole("button", { name: /new project/i }).first();
if (await nw.count()) await nw.click().catch(() => {});
await p.getByRole("button", { name: /create/i }).first().click();
await p.waitForURL(/studio\/(local|file)/);
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.waitForTimeout(1500);
ok(await p.locator(".npanel").count() === 0, "notes standaard dicht");

// ---- tonen via View
await p.locator("button.m:has-text('View')").click();
await p.locator(".viewdrop button", { hasText: /^Notes/ }).click();
await p.waitForTimeout(800);
const box = await p.locator(".npanel").boundingBox();
ok(box && box.x > 800, `notes staat rechts (x=${box?.x})`);
await p.locator(".notedoc").waitFor({ timeout: 8000 });
ok(await p.locator(".ntab.on", { hasText: "Lyrics" }).count() === 1, "eerste notitie heet Lyrics");

// ---- los in een eigen venster (de algemene route van docs/vensters.md): rechtsklik op de kop
await p.locator(".npanel .ph").click({ button: "right" });
await p.waitForTimeout(200);
ok(await p.locator(".ctxmenu button", { hasText: /own window/i }).count() === 1, "rechtsklik op de kop: Open in its own window");
await p.keyboard.press("Escape");

// ---- typen met Markdown-sneltoetsen
const doc = p.locator(".notedoc");
await doc.click();
await p.keyboard.type("# Verse 1");
await p.keyboard.press("Enter");
await p.keyboard.type("- first line");
await p.keyboard.press("Enter");
await p.keyboard.type("second line");
await p.keyboard.press("Enter");
await p.keyboard.press("Enter");
await p.keyboard.type("[] buy strings");
await p.keyboard.press("Enter");
await p.keyboard.press("Enter");
await p.keyboard.type("this is **loud** ");
await p.keyboard.press("Enter");
await p.keyboard.type("> whisper");
await p.keyboard.press("Enter");
await p.keyboard.press("Enter");
await p.keyboard.type("---");
await p.waitForTimeout(200);
ok(await doc.locator("h1", { hasText: "Verse 1" }).count() === 1, "# wordt een kop");
ok(await doc.locator("ul:not([data-type]) li").count() === 2, "- wordt een lijstje met twee regels");
ok(await doc.locator('ul[data-type="taskList"] li').count() === 1, "[] wordt een afvinklijstje");
ok(await doc.locator("strong", { hasText: "loud" }).count() === 1, "**loud** wordt vet");
ok(await doc.locator("blockquote", { hasText: "whisper" }).count() === 1, "> wordt een citaat");
ok(await doc.locator("hr").count() === 1, "--- wordt een lijn");

// ---- het /-menu
await p.keyboard.type("/head");
await p.waitForTimeout(200);
ok(await p.locator(".slashmenu .srow").count() >= 3, "/ opent het blokmenu");
await p.keyboard.press("ArrowDown");
await p.keyboard.press("Enter");
await p.keyboard.type("Chorus");
ok(await doc.locator("h2", { hasText: "Chorus" }).count() === 1, "/head + pijltje + Enter maakt Heading 2");
await p.keyboard.press("Enter");

// ---- :naam en de kiezer
await p.keyboard.type("on :fire");
await p.waitForTimeout(400);
ok(await p.locator(".emojipick.suggest .erow").count() > 0, ":fire toont voorstellen");
await p.keyboard.press("Enter");
await p.waitForTimeout(150);
ok((await doc.textContent()).includes("on 🔥"), "Enter zet 🔥 in de tekst");
await p.keyboard.type(" and ");
await p.locator('.ntools [data-act="emoji"]').click();
await p.waitForTimeout(400);
await p.locator(".emojipick.full").waitFor({ timeout: 3000 }).catch(() => {});
ok(await p.locator(".emojipick.full").count() === 1, "knop opent de volle kiezer");
await p.screenshot({ path: `${out}/notes-picker.png` });
await p.keyboard.type("guitar");
await p.waitForTimeout(200);
ok((await p.locator(".emojipick .esearch .q").textContent()) === "guitar", "typen zoekt in de kiezer");
await p.keyboard.press("Enter");
await p.waitForTimeout(150);
ok((await doc.textContent()).includes("and 🎸"), "Enter zet 🎸 op de cursor");
// sneltoets in de editor
await p.keyboard.press(`${MOD}+Alt+KeyE`);
await p.waitForTimeout(300);
ok(await p.locator(".emojipick.full").count() === 1, "Mod+Alt+E opent de kiezer in de editor");
await p.keyboard.press("Escape");
ok(await p.locator(".emojipick").count() === 0, "Esc sluit de kiezer");
ok(await p.locator(".npanel").count() === 1, "Esc in de kiezer laat het paneel staan");

// ---- plakken: Word en pdf
await p.keyboard.press("Enter");
const paste = (data) => p.evaluate((d) => {
  const dt = new DataTransfer();
  for (const [k, v] of Object.entries(d)) dt.setData(k, v);
  document.querySelector(".notedoc").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, data);
await paste({
  "text/html": `<html><head><style>p.MsoNormal{font-family:Calibri}</style></head><body><!--[if gte mso 9]><xml>x</xml><![endif]-->
<p class=MsoNormal style="color:red;font-size:22pt"><span style="font-family:Comic Sans MS">Word title<o:p></o:p></span></p>
<p class=MsoListParagraphCxSpFirst style="mso-list:l0 level1 lfo1"><span style='font-family:Symbol;mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span>Word bullet one</p>
<p class=MsoListParagraphCxSpLast style="mso-list:l0 level1 lfo1"><span style='font-family:Symbol;mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span>Word bullet two</p></body></html>`,
  "text/plain": "Word title\n· Word bullet one\n· Word bullet two",
});
await p.waitForTimeout(200);
const html = await doc.innerHTML();
ok(!/Comic|color:|font-size|·|mso/.test(html), "plakken uit Word: geen stijlen of opsommingstekens als tekst");
ok(await doc.locator("li", { hasText: "Word bullet two" }).count() === 1, "Word-opsomming wordt een lijstje");
await p.keyboard.press("Enter");
await p.keyboard.press("Enter");
await paste({ "text/plain": "PDF line with   wide spaces and a soft­hyphen\n- pdf item\n" });
await p.waitForTimeout(200);
ok((await doc.textContent()).includes("PDF line with wide spaces and a softhyphen"), "plakken uit pdf: spaties en afbreekstreepjes opgeschoond");
ok(await doc.locator("li", { hasText: "pdf item" }).count() === 1, "plakken van Markdown-tekst maakt een lijstje");

// ---- blokken aan een plek en de teleprompter (nieuwe notitie Script)
await p.locator(".ntab.add").click();
await p.waitForTimeout(600);
ok(await p.locator(".ntab.on", { hasText: "Script" }).count() === 1, "+ maakt de notitie Script");
const sdoc = p.locator(".notedoc");
await sdoc.click();
await p.keyboard.type("Line A");
await p.keyboard.press("Enter");
await p.keyboard.type("Line B");
await p.keyboard.press("Enter");
await p.keyboard.type("Line C");
// Line A aan maat 1 (de cursor staat op 0)
await sdoc.locator("p", { hasText: "Line A" }).click();
await p.locator('.ntools [data-act="pin"]').click();
// cursor naar ongeveer maat 5, dan Line B daaraan
const tl = p.locator(".lane.trk[data-track] > .tl").first();
const tb = await tl.boundingBox();
await p.mouse.click(tb.x + 72 * 4.2, tb.y + tb.height * 0.75);
await p.waitForTimeout(300);
await sdoc.locator("p", { hasText: "Line B" }).click();
await p.locator('.ntools [data-act="pin"]').click();
await p.waitForTimeout(400);
const labels = await sdoc.locator(".anchored").evaluateAll((els) => els.map((e) => e.getAttribute("data-label")));
ok(labels.length === 2 && labels[0] === "1" && /^5/.test(labels[1]), `twee blokken aan een plek: ${labels}`);
ok((await sdoc.locator(".now").first().textContent())?.includes("Line B"), "de cursor op maat 5: Line B is aan de beurt");
ok((await sdoc.locator(".now").allTextContents()).join("|").includes("Line C"), "Line C hoort bij het stuk van Line B");
await p.screenshot({ path: `${out}/notes-anchors.png` });
// klik op het label van Line A: de cursor springt naar maat 1
const la = await sdoc.locator(".anchored").first().boundingBox();
await p.mouse.click(la.x - 18, la.y + 8);
await p.waitForTimeout(400);
ok((await sdoc.locator(".now").first().textContent())?.includes("Line A"), "klik op het label springt erheen (Line A aan de beurt)");
// teleprompter
await p.locator('.ntools [data-act="prompter"]').click();
await p.waitForTimeout(500);
ok(await p.locator(".prompter").count() === 1, "leesstand opent");
ok((await p.locator(".prompter .pblk.now").first().textContent())?.includes("Line A"), "leesstand licht Line A op");
await p.screenshot({ path: `${out}/notes-prompter.png` });
await p.locator(".prompter .pblk.anch", { hasText: "Line B" }).click();
await p.waitForTimeout(400);
ok((await p.locator(".prompter .pblk.now").first().textContent())?.includes("Line B"), "klik in de leesstand springt naar Line B");
await p.keyboard.press("Escape");
ok(await p.locator(".prompter").count() === 0, "Esc sluit de leesstand");

// ---- rechtsklikken terwijl de editor de focus heeft (0.85.0 in de Mac-app: het menu ging meteen
// weer dicht). WKWebView stuurt daarbij een blur van het venster; die bootsen we na.
const rightWithFocus = async (loc, label) => {
  await p.locator(".notedoc").click();
  await p.keyboard.type("x");
  await loc.click({ button: "right" });
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  await p.waitForTimeout(250);
  const items = await p.locator(".ctxmenu button").allTextContents();
  const focus = await p.evaluate(() => !!document.activeElement?.closest(".notedoc"));
  ok(items.length > 0 && !focus, `${label}: menu blijft open met focus in de editor (${items.length} regels, focus weg: ${!focus})`);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(100);
};
await rightWithFocus(p.locator(".npanel .ph"), "kop van Notes");
await rightWithFocus(p.locator(".ntab.on"), "tab van Notes");
await rightWithFocus(p.locator(".lane.trk[data-track] .name").first(), "spoorkop");
await rightWithFocus(p.locator(".lane.special-click .name").first(), "Click-spoor");
// Ver na het openen sluit een blur van het venster het menu wel (naar een andere app).
await p.locator(".npanel .ph").click({ button: "right" });
await p.waitForTimeout(600);
await p.evaluate(() => window.dispatchEvent(new Event("blur")));
await p.waitForTimeout(150);
ok(await p.locator(".ctxmenu").count() === 0, "later naar een andere app: menu dicht");

// ---- bewaren, herladen
await p.waitForTimeout(1500);
await p.reload({ waitUntil: "networkidle" });
await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
await p.locator(".notedoc").waitFor({ timeout: 10000 });
await p.waitForTimeout(600);
ok(await p.locator(".ntab.on", { hasText: "Script" }).count() === 1, "na herladen staat Script open");
ok(await p.locator(".notedoc .anchored").count() === 2, "na herladen hangen de blokken nog aan hun plek");
await p.locator(".ntab", { hasText: "Lyrics" }).click();
await p.waitForTimeout(500);
ok((await p.locator(".notedoc").textContent()).includes("🔥"), "na herladen staat de lyrics-tekst er met emoji");

// ---- undo van het project (buiten de editor)
await p.locator(".notedoc").click();
await p.keyboard.press(`${MOD}+End`);
await p.keyboard.press("Enter");
await p.keyboard.type("undo me");
await p.waitForTimeout(900);
await p.mouse.click(tb.x + 72 * 2, tb.y + tb.height * 0.75);
await p.keyboard.press(`${MOD}+KeyZ`);
await p.waitForTimeout(500);
ok(!(await p.locator(".notedoc").textContent()).includes("undo me"), "Ctrl/Cmd+Z buiten de editor haalt de laatste notitie-wijziging weg");

// ---- emoji in een spoornaam (gewoon tekstveld)
await p.locator(".lane.trk[data-track] .name").first().dblclick();
await p.waitForTimeout(300);
const inp = p.locator("input.name.edit");
ok(await inp.count() === 1, "spoornaam hernoemen");
await p.waitForTimeout(150);
ok(await p.locator(".emojibtn").count() === 1, "tekstveld krijgt het emoji-knopje");
await p.keyboard.press("End");
await p.keyboard.type(" :guit");
await p.waitForTimeout(300);
ok(await p.locator(".emojipick.suggest").count() === 1, ":guit in een tekstveld toont voorstellen");
await p.keyboard.press("Enter");
await p.waitForTimeout(100);
ok((await inp.inputValue()).endsWith("🎸"), `Enter zet 🎸 in het veld (${await inp.inputValue()})`);
// de knop: kiezer zonder dat het veld sluit
await p.locator(".emojibtn").click();
await p.waitForTimeout(300);
ok(await p.locator(".emojipick.full").count() === 1 && (await inp.count()) === 1, "knopje opent de kiezer, het veld blijft open");
await p.locator(".emojipick .ecell").first().click();
await p.waitForTimeout(100);
await p.keyboard.press("Enter");
await p.waitForTimeout(400);
const trackName = await p.locator(".lane.trk[data-track] .name").first().textContent();
ok(/🎸/.test(trackName ?? ""), `spoornaam met emoji bewaard: ${trackName}`);

// ---- Mix: het paneel en typen werken daar ook
await p.locator(".views button", { hasText: "Mix" }).first().click();
await p.waitForTimeout(800);
ok(await p.locator(".mixmain .npanel .notedoc").count() === 1, "notes staat ook in Mix");
await p.locator(".notedoc").click();
await p.keyboard.press(`${MOD}+End`);
await p.keyboard.press("Enter");
await p.keyboard.type("from mix :tada");
await p.waitForTimeout(300);
await p.keyboard.press("Enter");
ok((await p.locator(".notedoc").textContent()).includes("from mix 🎉"), "typen en :naam in Mix");
await p.mouse.click(5, 5);
await p.keyboard.press(`${MOD}+Alt+KeyN`);
await p.waitForTimeout(400);
ok(await p.locator(".npanel").count() === 0, "Mod+Alt+N verbergt notes in Mix");
ok(await p.locator(".prail button", { hasText: "Notes" }).count() === 1, "rand van notes in Mix");
await p.locator(".prail button", { hasText: "Notes" }).click();
await p.waitForTimeout(400);
ok(await p.locator(".npanel").count() === 1, "klik op de rand toont notes weer");
await p.locator(".views button", { hasText: "Edit" }).first().click();
await p.waitForTimeout(400);

ok(errors.length === 0, `geen fouten op de pagina ${errors.join(" | ")}`);
await b.close();
console.log(fails ? `${fails} fout(en)` : "alles goed");
process.exit(fails ? 1 : 0);
