// Controles voor spraak naar tekst (docs/stt.md), de kant van het scherm. Draait in `pnpm verify:theory`.

import { anchorsOf } from "../src/lib/notes";
import { TRANSCRIPT_ID, transcriptBlocks, transcriptInto } from "../src/lib/stt";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}
// Een region op maat 2, 120 bpm in 4/4 (2 s per maat): seconde 3 van het stuk is maat 3,5.
const barOf = (s: number) => 2 + s / 2;
const segs = [{ t0: 0, t1: 2, text: " Welkom bij de cursus." }, { t0: 3, t1: 4, text: "  " }, { t0: 3, t1: 5, text: "Vandaag oefenen we." }];
const blocks = transcriptBlocks("VO take 1", segs, barOf);
check("kop en zinnen", blocks.map((b) => [b.type, b.attrs?.at, b.content?.[0]?.text]), [["heading", 2, "VO take 1"], ["paragraph", 2, "Welkom bij de cursus."], ["paragraph", 3.5, "Vandaag oefenen we."]]);
check("leeg", transcriptBlocks("x", [{ t0: 0, t1: 1, text: " " }], barOf), []);
// Nieuwe notitie, dan een tweede keer erachter; andere notities blijven.
const lyrics = { id: "lyrics", name: "Lyrics", doc: { type: "doc", content: [{ type: "paragraph" }] } };
let notes = transcriptInto([lyrics], blocks);
check("nieuwe notitie", notes.map((n) => [n.id, n.doc.content!.length]), [["lyrics", 1], [TRANSCRIPT_ID, 3]]);
notes = transcriptInto(notes, transcriptBlocks("VO take 2", [{ t0: 0, t1: 1, text: "Nog een." }], (s) => 8 + s));
check("erachter", notes[1].doc.content!.length, 5);
check("plekken klikbaar", anchorsOf(notes[1].doc).map((a) => a.at), [2, 2, 3.5, 8, 8]);
// Een lege nieuwe notitie Transcript (alleen een lege alinea) wordt vervangen, niet aangevuld.
const empty = [{ id: TRANSCRIPT_ID, name: "Transcript", doc: { type: "doc", content: [{ type: "paragraph" }] } }];
check("lege notitie", transcriptInto(empty, blocks)[0].doc.content!.length, 3);

if (failures) {
  console.log(`\n${failures} controle(s) mislukt (spraak naar tekst).`);
  process.exit(1);
}
console.log("Spraak naar tekst: alle controles kloppen.");
