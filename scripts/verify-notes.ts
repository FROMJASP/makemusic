// Controles voor notities en emoji (src/lib/notes.ts, src/lib/emoji.ts; docs/notes.md). Draait in
// `pnpm verify:theory`. De verwachte waarden zijn met de hand uitgeschreven.

import { anchorsOf, cleanNotes, docToText, notesToText, sectionAt, textToDoc, textToNotes, type Note, type PMNode } from "../src/lib/notes";
import { colonQuery, graphemes, parseEmojiData, searchEmoji, sliceGraphemes, withoutEmoji } from "../src/lib/emoji";
import { EMOJI_GROUPS } from "../src/lib/emojiData";
import { safeName } from "../src/lib/exportPlan";
import { readDawproject, writeDawproject } from "../src/lib/dawproject";
import { emptySong } from "../src/lib/song";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

const p = (t: string, at?: number): PMNode => ({ type: "paragraph", ...(at != null ? { attrs: { at } } : {}), content: [{ type: "text", text: t }] });

// ---- ankers en wat aan de beurt is
const doc: PMNode = { type: "doc", content: [p("intro"), p("A", 0), p("a2"), p("B", 4), p("C", 2.5), p("c2")] };
check("anchorsOf", anchorsOf(doc), [{ index: 1, at: 0 }, { index: 3, at: 4 }, { index: 4, at: 2.5 }]);
// Voor maat 0 is nog niets aan de beurt: alleen A hangt op 0, dus vanaf 0 is A het.
check("sectionAt 0", sectionAt(anchorsOf(doc), 0, 6), { from: 1, to: 3 });
check("sectionAt 2", sectionAt(anchorsOf(doc), 2, 6), { from: 1, to: 3 });
// Op 3 is C (2.5) de grootste plek die voorbij is; C loopt tot het eind (niets met een plek erna).
check("sectionAt 3", sectionAt(anchorsOf(doc), 3, 6), { from: 4, to: 6 });
// Op 4 wint B (4 > 2.5), en B loopt tot C (index 4).
check("sectionAt 4", sectionAt(anchorsOf(doc), 4, 6), { from: 3, to: 4 });
check("sectionAt zonder ankers", sectionAt([], 3, 6), null);
check("sectionAt voor het eerste anker", sectionAt([{ index: 2, at: 1 }], 0.5, 6), null);

// ---- tekst heen en terug
const md = "# Verse 1\n- first\n- second\n- [x] done\n- [ ] todo\n> quiet\n---\n1. one\n2. two\nplain 🔥";
const d2 = textToDoc(md);
check(
  "textToDoc blokken",
  (d2.content ?? []).map((b) => b.type),
  ["heading", "bulletList", "taskList", "blockquote", "horizontalRule", "orderedList", "paragraph"],
);
check("textToDoc afgevinkt", d2.content![2].content!.map((x) => x.attrs?.checked), [true, false]);
check("docToText(textToDoc) is gelijk", docToText(d2), md);
check("textToDoc pdf-regels", textToDoc("\n\nline one\nline two\n\n").content!.length, 2);
const notes: Note[] = [
  { id: "a", name: "Lyrics", doc: textToDoc("# Verse\nhello") },
  { id: "b", name: "Script 🎬", doc: textToDoc("take one") },
];
const txt = notesToText(notes);
check("notesToText", txt, "## Lyrics\n\n# Verse\nhello\n\n## Script 🎬\n\ntake one");
check(
  "textToNotes(notesToText)",
  textToNotes(txt).map((n) => [n.name, docToText(n.doc)]),
  [["Lyrics", "# Verse\nhello"], ["Script 🎬", "take one"]],
);
check("textToNotes zonder kopjes", textToNotes("just text").map((n) => n.name), ["Notes"]);
check("cleanNotes", cleanNotes([{ id: "x", name: "", doc: { type: "nope" } }, { id: "x" }, 3]).map((n) => [n.id, n.name, n.doc.type]), [["x", "Notes", "doc"]]);

// ---- emoji
const list = parseEmojiData(EMOJI_GROUPS);
check("aantal emoji (tot en met 14.0)", list.length > 1700 && list.length < 2000, true);
check("zoek fire", searchEmoji(list, "fire", 1).map((x) => x.e), ["🔥"]);
check("zoek fir (kortste naam eerst)", searchEmoji(list, "fir", 1).map((x) => x.e), ["🔥"]);
check("zoek guitar", searchEmoji(list, "guitar", 1).map((x) => x.e), ["🎸"]);
check("zoek :tada", searchEmoji(list, ":tada", 1).map((x) => x.e), ["🎉"]);
check("zoek microphone", searchEmoji(list, "microphone", 1).map((x) => x.e), ["🎤"]);
check("colonQuery", [colonQuery("on :fir"), colonQuery("12:30"), colonQuery(":x"), colonQuery("(:smile")], ["fir", null, null, "smile"]);
check("graphemes", graphemes("a👍🏽🇳🇱👨‍👩‍👧b").length, 5);
check("sliceGraphemes", sliceGraphemes("ab👍🏽🇳🇱cd", 3), "ab👍🏽");
check("sliceGraphemes los half teken weg", sliceGraphemes("ab\ud83d", 10), "ab");
check("withoutEmoji", withoutEmoji("Vocals 🎤 take 2 🇳🇱 👍🏽!"), "Vocals take 2 !");
// Bestandsnamen: emoji mogen (macOS, Windows en Linux kennen ze), nooit doormidden.
check("safeName met emoji", safeName("Mix 🎸🔥: final"), "Mix 🎸🔥 final");
check("safeName kort niet doormidden", [...safeName("x".repeat(119) + "🎸🎸")].length, 120);

// ---- DAWproject: notities als Comment en terug
const song = { ...emptySong({ tonic: "C", mode: "major" }, { verse: "Verse", chorus: "Chorus" }), notes };
const out = writeDawproject({ title: "Notes 🎶", data: song, takes: [], audio: new Map(), appVersion: "0.78.0" });
let n = 0;
const back = readDawproject(out.bytes, { newId: () => `id${++n}` });
check("DAWproject titel met emoji", back.title, "Notes 🎶");
check("DAWproject notities terug", (back.data.notes ?? []).map((x) => [x.name, docToText(x.doc)]), [["Lyrics", "# Verse\nhello"], ["Script 🎬", "take one"]]);
const plain = writeDawproject({ title: "x", data: emptySong({ tonic: "C", mode: "major" }, { verse: "V", chorus: "C" }), takes: [], audio: new Map(), appVersion: "0.78.0" });
check("DAWproject zonder notities", readDawproject(plain.bytes, { newId: () => `p${++n}` }).data.notes, undefined);

if (failures) {
  console.log(`${failures} fout(en) in notities en emoji`);
  process.exit(1);
}
console.log("notities en emoji: alles klopt");
