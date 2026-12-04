// Controles voor MusicXML (src/lib/notation/musicxml.ts, stap 4 van docs/notatie.md). Draait in `pnpm verify:theory`.
// Elke verwachting met de hand uitgeschreven: divisions 48 per kwartnoot, dus een kwart is 48, een halve 96, een hele
// maat 4/4 192, een triool-achtste 16.

import { strToU8, zipSync } from "fflate";
import { fifthsOf, keyOfFifths, readMusicXml, readMxl, writeMusicXml, type XmlIn, type XmlNote, type XmlPartIn } from "../src/lib/notation/musicxml";
import type { Key } from "../src/lib/theory";

let failures = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${e}\n      gekregen: ${a}`);
  }
}

const C: Key = { tonic: "C", mode: "major" };
const G: Key = { tonic: "G", mode: "major" };
const bars44 = (n: number) => Array.from({ length: n }, (_, i) => ({ start: i * 4, len: 4, num: 4, den: 4 }));
const song = (parts: XmlPartIn[], key = C, n = 1): XmlIn => ({ title: "Test", bars: bars44(n), keyAt: () => key, tempos: [{ q: 0, bpm: 120 }], parts });
const nt = (id: string, pitch: number, start: number, length: number, extra: Partial<XmlNote> = {}): XmlNote => ({ id, pitch, start, length, ...extra });

// Een eigen, losse samenvatting van elke <note>, zodat de controle niet de lezer van de code gebruikt.
const tag = (s: string, t: string) => s.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1];
function summary(xml: string): string[] {
  return [...xml.matchAll(/<note[ >][\s\S]*?<\/note>/g)].map(([n]) => {
    const parts: string[] = [];
    if (n.includes("<chord/>")) parts.push("+");
    if (n.includes("<rest")) parts.push("rest");
    else {
      const alter = Number(tag(n, "alter") ?? 0);
      parts.push(`${tag(n, "step")}${alter > 0 ? "#".repeat(alter) : "b".repeat(-alter)}${tag(n, "octave")}`);
    }
    parts.push(tag(n, "duration")!);
    parts.push(n.includes('measure="yes"') ? "measure" : tag(n, "type")!);
    if (n.includes("<dot/>")) parts.push("dot");
    if (tag(n, "accidental")) parts.push(`acc:${tag(n, "accidental")}`);
    for (const [, t] of n.matchAll(/<tie type="(\w+)"\/>/g)) parts.push(`tie:${t}`);
    if (n.includes("<time-modification>")) parts.push("3:2");
    if (tag(n, "staff")) parts.push(`staff${tag(n, "staff")}`);
    if (tag(n, "fret")) parts.push(`tab${tag(n, "string")}/${tag(n, "fret")}`);
    return parts.join(" ");
  });
}

// 1. C D E in C majeur, twee maten: de tweede is een hele-maat-rust.
let xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 60, 0, 1), nt("b", 62, 1, 1), nt("c", 64, 2, 2)] }], C, 2));
check("C D E en een lege maat", summary(xml), ["C4 48 quarter", "D4 48 quarter", "E4 96 half", "rest 192 measure"]);
check("divisions 48", tag(xml, "divisions"), "48");
check("C majeur: geen voortekens", [tag(xml, "fifths"), tag(xml, "mode")], ["0", "major"]);
check("maatsoort 4/4", [tag(xml, "beats"), tag(xml, "beat-type")], ["4", "4"]);
check("G-sleutel op de tweede lijn", [tag(xml, "sign"), tag(xml, "line")], ["G", "2"]);
check("tempo 120", [tag(xml, "per-minute"), xml.includes('<sound tempo="120"/>')], ["120", true]);
check("naam van de part", xml.includes('<score-part id="P1"><part-name>Keys</part-name>'), true);
check("instrument: vleugel (programma 1)", xml.includes('<midi-instrument id="P1-I1"><midi-program>1</midi-program></midi-instrument>'), true);

// 2. G majeur: F# staat in de voortekening (geen teken), F krijgt een herstellingsteken; daarna een halve rust.
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 66, 0, 1), nt("b", 65, 1, 1)] }], G));
check("G majeur: F# zonder teken, F met herstel", summary(xml), ["F#4 48 quarter", "F4 48 quarter acc:natural", "rest 96 half"]);
check("G majeur: een kruis", tag(xml, "fifths"), "1");

// 3. Een noot over de maatstreep: rusten ervoor (halve en kwart, geen gepunteerde rust), boog, rusten erna.
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 60, 3, 2)] }], C, 2));
check("boog over de maatstreep", summary(xml), ["rest 96 half", "rest 48 quarter", "C4 48 quarter tie:start", "C4 48 quarter tie:stop", "rest 48 quarter", "rest 96 half"]);

// 4. Triool-achtsten op de eerste tel: elk 16 (een derde kwart), geschreven als achtste met 3:2.
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 60, 0, 1 / 3), nt("b", 62, 1 / 3, 1 / 3), nt("c", 64, 2 / 3, 1 / 3)] }]));
check("triool", summary(xml), ["C4 16 eighth 3:2", "D4 16 eighth 3:2", "E4 16 eighth 3:2", "rest 48 quarter", "rest 96 half"]);

// 5. Akkoord C E G als hele noot: de tweede en derde met <chord/>.
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 60, 0, 4), nt("b", 64, 0, 4), nt("c", 67, 0, 4)] }]));
check("akkoord", summary(xml), ["C4 192 whole", "+ E4 192 whole", "+ G4 192 whole"]);

// 6. Gepunteerde kwart en een achtste.
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 60, 0, 1.5), nt("b", 62, 1.5, 0.5), nt("c", 64, 2, 2)] }]));
check("gepunteerde kwart", summary(xml), ["C4 72 quarter dot", "D4 24 eighth", "E4 96 half"]);

// 7. Tab: gitaar (sleutel G 8vb) met een TAB-balk eronder zoals Guitar Pro het schrijft: dezelfde noot op balk 2 met
// snaar en fret (C4 op de B-snaar fret 1), zes lijnen, stemming van laag naar hoog, capo.
xml = writeMusicXml(song([{ id: "p", name: "Guitar", notes: [nt("a", 60, 0, 4)], score: { tab: "with" } }]));
check("tab: notenbalk en TAB-balk", summary(xml), ["C4 192 whole staff1", "C4 192 whole staff2 tab2/1"]);
check("gitaarsleutel: G, een octaaf lager", [tag(xml, "sign"), tag(xml, "clef-octave-change")], ["G", "-1"]);
check("instrument: staalsnarige gitaar (programma 26)", tag(xml, "midi-program"), "26");
check(
  "TAB-balk: twee balken, TAB-sleutel, zes lijnen, backup",
  [tag(xml, "staves"), xml.includes('<clef number="2"><sign>TAB</sign><line>5</line></clef>'), xml.includes('<staff-details number="2"><staff-lines>6</staff-lines>'), xml.includes("<backup><duration>192</duration></backup>")],
  ["2", true, true, true],
);
check(
  "stemming: lijn 1 is de lage E",
  [...xml.matchAll(/<staff-tuning line="(\d)"><tuning-step>(\w)<\/tuning-step><tuning-octave>(\d)<\/tuning-octave><\/staff-tuning>/g)].map((m) => `${m[1]}:${m[2]}${m[3]}`),
  ["1:E2", "2:A2", "3:D3", "4:G3", "5:B3", "6:E4"],
);
xml = writeMusicXml(song([{ id: "p", name: "Guitar", notes: [nt("a", 62, 0, 4)], score: { tab: "with", capo: 2 } }]));
check("capo 2: D4 op de B-snaar fret 1 vanaf de capo", [summary(xml)[1], tag(xml, "capo")], ["D4 192 whole staff2 tab2/1", "2"]);

// 8. Piano: twee balken, de linkerhand na een backup van een hele maat.
xml = writeMusicXml(song([{ id: "p", name: "Piano", notes: [nt("a", 72, 0, 4), nt("b", 48, 0, 4)], score: { staff: "grand" } }]));
check("piano: twee balken", summary(xml), ["C5 192 whole staff1", "C3 192 whole staff2"]);
check("piano: staves, backup, F-sleutel", [tag(xml, "staves"), xml.includes("<backup><duration>192</duration></backup>"), xml.includes('<clef number="2"><sign>F</sign><line>4</line></clef>')], ["2", true, true]);

// 9. Toonsoorten.
check("E majeur: vier kruisen", fifthsOf({ tonic: "E", mode: "major" }), 4);
check("Eb mineur: zes mollen", fifthsOf({ tonic: "Eb", mode: "minor" }), -6);
check("-3 mineur is C mineur", keyOfFifths(-3, "minor"), { tonic: "C", mode: "minor" });
check("2 majeur is D majeur", keyOfFifths(2, "major"), { tonic: "D", mode: "major" });

// 10. Lezen, met de hand geschreven zoals andere programma's het doen: divisions 2, F majeur, 3/4, tempo 90.
// Maat 1: Bb4 met D5 erbij (akkoord), een rust, A4 met boog; maat 2: A4 (vervolg van de boog, een halve), G4.
const handXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <movement-title>Hand</movement-title>
  <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>-1</fifths><mode>major</mode></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <direction placement="above"><direction-type><words>Calm</words></direction-type><sound tempo="90"/></direction>
      <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
      <note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
      <note><rest/><duration>2</duration><voice>1</voice><type>quarter</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/><voice>1</voice><type>quarter</type><notations><tied type="start"/></notations></note>
    </measure>
    <measure number="2">
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>1</voice><type>half</type><notations><tied type="stop"/></notations></note>
      <note><grace/><pitch><step>C</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>`;
let read = readMusicXml(handXml);
const brief = (ns: XmlNote[]) => ns.map((n) => [n.pitch, n.start, n.length, n.spell, n.tab ? `${n.tab.s}/${n.tab.f}` : null]);
check("lezen: titel, tempo, maatsoort, toonsoort", [read.title, read.bpm, read.meters, read.keys], ["Hand", 90, [{ bar: 0, num: 3, den: 4 }], [{ bar: 0, key: { tonic: "F", mode: "major" } }]]);
// Bb4 = 70 (B is letter 6), D5 = 74 (letter 1), A4 = 69 van tel 2 drie tellen lang (letter 5), G4 = 67 op tel 5 (letter 4).
check("lezen: noten, akkoord, boog, versiering weg", brief(read.parts[0].notes), [[70, 0, 1, 6, null], [74, 0, 1, 1, null], [69, 2, 3, 5, null], [67, 5, 1, 4, null]]);
check("lezen: naam en balk", [read.parts[0].name, read.parts[0].score], ["Flute", { staff: "treble" }]);

// 11. Lezen: piano met backup, en een opmaat van één tel (de volgende maat begint dan op tel 1).
read = readMusicXml(`<score-partwise><part-list><score-part id="A"><part-name>Piano</part-name></score-part></part-list><part id="A">
  <measure number="0" implicit="yes"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note></measure>
  <measure number="1"><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><staff>1</staff></note>
    <backup><duration>4</duration></backup>
    <note><pitch><step>C</step><alter>1</alter><octave>3</octave></pitch><duration>4</duration><voice>5</voice><staff>2</staff></note></measure>
</part></score-partwise>`);
// G4 op 0; C#3 (49) en C5 (72) op 1, vier tellen.
check("lezen: opmaat en twee balken", [brief(read.parts[0].notes), read.parts[0].score], [[[67, 0, 1, 4, null], [49, 1, 4, 0, null], [72, 1, 4, 0, null]], { staff: "grand" }]);

// 12. Lezen: tab met stemming en capo; standaardstemming wordt herkend.
read = readMusicXml(`<score-partwise><part-list><score-part id="G"><part-name>Gtr</part-name></score-part></part-list><part id="G"><measure number="1">
  <attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef><staff-details><staff-lines>6</staff-lines>
  <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning><staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
  <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
  <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
  <capo>2</capo></staff-details></attributes>
  <note><pitch><step>B</step><octave>3</octave></pitch><duration>4</duration><notations><technical><string>3</string><fret>2</fret></technical></notations></note>
</measure></part></score-partwise>`);
// B3 = 59 = G-snaar (55) + capo 2 + fret 2.
check("lezen: tab, stemming, capo", [brief(read.parts[0].notes), read.parts[0].score], [[[59, 0, 4, 6, "3/2"]], { staff: "guitar", tab: "with", tuning: "standard", capo: 2 }]);

// 12b. Lezen zoals Guitar Pro en MuseScore schrijven: notenbalk plus TAB-balk; snaar en fret gaan naar de noot op de
// notenbalk. En een bestand met alleen een TAB-balk: dan zijn dat de noten.
const twoStaves = (withStaff: boolean) => `<score-partwise><part-list><score-part id="G"><part-name>Gtr</part-name></score-part></part-list><part id="G"><measure number="1">
  <attributes><divisions>1</divisions>${withStaff ? "<staves>2</staves>" : ""}${withStaff ? '<clef number="1"><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>' : ""}<clef number="${withStaff ? 2 : 1}"><sign>TAB</sign><line>5</line></clef></attributes>
  ${withStaff ? "<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><staff>1</staff></note><backup><duration>4</duration></backup>" : ""}
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>5</voice><staff>${withStaff ? 2 : 1}</staff><notations><technical><string>2</string><fret>5</fret></technical></notations></note>
</measure></part></score-partwise>`;
read = readMusicXml(twoStaves(true));
// E4 = 64: de B-snaar fret 5 (zelfde toon als de hoge E open).
check("lezen: TAB-balk naast de notenbalk", [brief(read.parts[0].notes), read.parts[0].score], [[[64, 0, 4, 2, "2/5"]], { staff: "guitar", tab: "with" }]);
read = readMusicXml(twoStaves(false));
check("lezen: alleen een TAB-balk", [brief(read.parts[0].notes), read.parts[0].score], [[[64, 0, 4, 2, "2/5"]], { tab: "with" }]);

// 13. Heen en terug: piano met akkoord en linkerhand, gitaar met een eigen spelling (Gb) en een eigen tab.
const rt = song(
  [
    { id: "p", name: "Piano", notes: [nt("a", 60, 0, 2), nt("b", 64, 0, 2), nt("c", 67, 0, 2), nt("d", 57, 2, 2)], score: { staff: "grand" } },
    { id: "g", name: "Guitar", notes: [nt("e", 40, 0, 1), nt("f", 54, 1, 1, { spell: 4 }), nt("h", 59, 2, 2, { tab: { s: 3, f: 4 } })], score: { tab: "with" } },
  ],
  C,
  2,
);
read = readMusicXml(writeMusicXml(rt));
check("rondgang: titel en tempo", [read.title, read.bpm], ["Test", 120]);
// C E G (letters 0 2 4) en A3 (letter 5) op tel 2.
check("rondgang: piano", brief(read.parts[0].notes), [[60, 0, 2, 0, null], [64, 0, 2, 2, null], [67, 0, 2, 4, null], [57, 2, 2, 5, null]]);
// E2 open op de lage E; Gb3 (54) als G (letter 4) op de D-snaar fret 4; B3 houdt zijn eigen G-snaar fret 4.
check("rondgang: gitaar met spelling en tab", brief(read.parts[1].notes), [[40, 0, 1, 2, "6/0"], [54, 1, 1, 4, "4/4"], [59, 2, 2, 6, "3/4"]]);
check("rondgang: balken", [read.parts[0].score, read.parts[1].score], [{ staff: "grand" }, { staff: "guitar", tab: "with", tuning: "standard" }]);

// 14. .mxl: de partituur via META-INF/container.xml.
const zip = zipSync({
  "META-INF/container.xml": strToU8('<?xml version="1.0"?><container><rootfiles><rootfile full-path="music/song.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>'),
  "music/song.musicxml": strToU8(handXml),
});
check(".mxl uitpakken", readMxl(zip), handXml);

// Twee stemmen: E5 en D5 (halven) boven een hele C4; stem 1, terug naar het begin (backup 192), stem 2.
{
  const voices = (x: string) => [...x.matchAll(/<voice>(\d+)<\/voice>/g)].map((m) => m[1]);
  let vx = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("e", 76, 0, 2), nt("d", 74, 2, 2), nt("c", 60, 0, 4)], score: { voices: true } }]));
  check("twee stemmen: noten", summary(vx), ["E5 96 half", "D5 96 half", "C4 192 whole"]);
  check("twee stemmen: voice 1, 1, 2", voices(vx), ["1", "1", "2"]);
  check("twee stemmen: één backup van een maat", [...vx.matchAll(/<backup><duration>192<\/duration><\/backup>/g)].length, 1);
  // Piano met een eigen stem 2 op de onderste balk: daar voice 5 (een rust van een maat) en voice 6.
  vx = writeMusicXml(song([{ id: "p", name: "Piano", notes: [nt("h", 72, 0, 4), nt("l", 48, 0, 4, { voice: 2 })], score: { staff: "grand" } }]));
  check("piano: stem 2 onder", summary(vx), ["C5 192 whole staff1", "rest 192 measure staff2", "C3 192 whole staff2"]);
  check("piano: voice 1, 5, 6", voices(vx), ["1", "5", "6"]);
  // Lezen: twee stemmen in een met de hand geschreven maat.
  const two = readMusicXml(`<score-partwise><part-list><score-part id="P"><part-name>K</part-name></score-part></part-list><part id="P"><measure number="1">
<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice></note>
<backup><duration>8</duration></backup>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice></note>
</measure></part></score-partwise>`);
  check("lezen: stem 2 op C4", two.parts[0].notes.map((n) => [n.pitch, n.start, n.length, n.voice ?? 1]), [[60, 0, 4, 2], [76, 0, 2, 1], [74, 2, 2, 1]]);
  // Heen en terug.
  const back = readMusicXml(writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("e", 76, 0, 2), nt("d", 74, 2, 2), nt("c", 60, 0, 4)], score: { voices: true } }])));
  check("heen en terug met twee stemmen", back.parts[0].notes.map((n) => [n.pitch, n.voice ?? 1]), [[60, 2], [76, 1], [74, 1]]);
}

// Dynamiek uit de aanslag: p op tel 1, f op tel 3 (offset 96); crescendo over vijf achtsten van p naar f.
{
  // De plek van elk teken: de duur van de noten ervoor (akkoordnoten tellen niet), plus zijn offset.
  const dirs = (x: string) => {
    const out: string[] = [];
    let pos = 0;
    for (const [m] of x.matchAll(/<direction placement="\w+">[\s\S]*?<\/direction>|<note[ >][\s\S]*?<\/note>|<backup>[\s\S]*?<\/backup>/g)) {
      if (m.startsWith("<backup")) pos -= Number(tag(m, "duration"));
      else if (m.startsWith("<note")) pos += m.includes("<chord/>") ? 0 : Number(tag(m, "duration"));
      else {
        const what = m.match(/<dynamics><(\w+)\/><\/dynamics>/)?.[1] ?? m.match(/<wedge type="(\w+)"\/>/)?.[1] ?? m.match(/<words>([^<]*)<\/words>/)?.[1];
        if (what) out.push(`${what}@${pos + Number(tag(m, "offset") ?? 0)}`);
      }
    }
    return out;
  };
  let dx = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 60, 0, 1, { vel: 49 }), nt("b", 62, 1, 1, { vel: 49 }), nt("c", 64, 2, 1, { vel: 96 }), nt("d", 65, 3, 1, { vel: 96 })] }]));
  check("p en f als tekens", dirs(dx), ["p@0", "f@96"]);
  dx = writeMusicXml(song([{ id: "p", name: "Keys", notes: [49, 60, 72, 84, 96].map((vel, i) => nt(`n${i}`, 60, i * 0.5, 0.5, { vel })) }]));
  check("crescendo van p naar f", dirs(dx), ["p@0", "crescendo@0", "f@96", "stop@96"]);
  dx = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 60, 0, 1, { vel: 49 }), nt("b", 62, 1, 1, { vel: 96 })], score: { dynamics: false } }]));
  check("dynamiek uit: geen tekens", dirs(dx), []);
  // Articulaties uit de expression map: de eerste (Sustain) is de standaard, de tweede is staccato, de derde pizzicato.
  const artMap = { name: "Strings", arts: [{ id: "s", name: "Sustain" }, { id: "t", name: "Staccato" }, { id: "z", name: "Pizzicato" }] };
  dx = writeMusicXml(song([{ id: "p", name: "Strings", artMap, notes: [nt("a", 60, 0, 1), nt("b", 62, 1, 1, { art: "t" }), nt("c", 64, 2, 1, { art: "z" }), nt("d", 65, 3, 1)] }]));
  check("staccato op de tweede noot", [...dx.matchAll(/<note[ >][\s\S]*?<\/note>/g)].map(([n]) => n.includes("<staccato/>")), [false, true, false, false]);
  check("pizz. en arco", dirs(dx), ["pizz.@96", "arco@144"]);
  // Lezen uit een ander programma: geen aanslag op de noten, wel tekens: p voor de eerste twee, f voor de rest.
  const rd = readMusicXml(`<score-partwise><part-list><score-part id="P"><part-name>K</part-name></score-part></part-list><part id="P"><measure number="1">
<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<direction><direction-type><dynamics><p/></dynamics></direction-type></direction>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note>
<direction><direction-type><dynamics><f/></dynamics></direction-type></direction>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration></note>
</measure></part></score-partwise>`);
  check("lezen: aanslag uit de tekens", rd.parts[0].notes.map((n) => n.vel), [49, 49, 96, 96]);
}

// Liedtekst: "Hap-py birth-day" op vier kwarten.
{
  const lyr = (x: string) =>
    [...x.matchAll(/<lyric number="1"><syllabic>(\w+)<\/syllabic><text>([^<]*)<\/text><\/lyric>/g)].map(([, sy, t]) => `${t}:${sy}`);
  const lx = writeMusicXml(song([{ id: "p", name: "Voice", notes: [nt("a", 67, 0, 1, { lyric: "Hap-" }), nt("b", 67, 1, 1, { lyric: "py" }), nt("c", 69, 2, 1, { lyric: "birth-" }), nt("d", 67, 3, 1, { lyric: "day" })] }]));
  check("lettergrepen met hun plaats in het woord", lyr(lx), ["Hap:begin", "py:end", "birth:begin", "day:end"]);
  check("heen en terug", readMusicXml(lx).parts[0].notes.map((n) => n.lyric), ["Hap-", "py", "birth-", "day"]);
  const mid = readMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><lyric number="1"><syllabic>begin</syllabic><text>ev</text></lyric></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><lyric number="1"><syllabic>middle</syllabic><text>ery</text></lyric><lyric number="2"><syllabic>single</syllabic><text>x</text></lyric></note>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><lyric><syllabic>end</syllabic><text>one</text></lyric></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice></note>
</measure></part></score-partwise>`);
  check("lezen: begin, middle, end", mid.parts[0].notes.map((n) => n.lyric ?? null), ["ev-", "ery-", "one", null]);
  // Het tweede couplet staat op D als verses[0]; de andere noten hebben geen tweede couplet.
  check("lezen: het tweede couplet", mid.parts[0].notes.map((n) => n.verses ?? null), [null, ["x"], null, null]);

  // Twee coupletten en een verlengstreep: couplet 1 "love_" op G (dan A en B zonder tekst) en "me" op C; couplet 2 "Oh"
  // "my" op G en A. Couplet 2 op A is een losse lettergreep (single).
  const two = writeMusicXml(
    song([{ id: "p", name: "Voice", notes: [nt("a", 67, 0, 1, { lyric: "love_", verses: ["Oh"] }), nt("b", 69, 1, 1, { verses: ["my"] }), nt("c", 71, 2, 1), nt("d", 72, 3, 1, { lyric: "me" })] }]),
  );
  const lyrAll = [...two.matchAll(/<lyric number="(\d)">(.*?)<\/lyric>/g)].map(([, n, x]) => `${n}:${x}`);
  check("twee coupletten geschreven", lyrAll, [
    "1:<syllabic>single</syllabic><text>love</text><extend/>",
    "2:<syllabic>single</syllabic><text>Oh</text>",
    "2:<syllabic>single</syllabic><text>my</text>",
    "1:<syllabic>single</syllabic><text>me</text>",
  ]);
  const back = readMusicXml(two).parts[0].notes;
  check("twee coupletten terug", back.map((n) => [n.lyric ?? null, n.verses ?? null]), [["love_", ["Oh"]], [null, ["my"]], [null, null], ["me", null]]);
  // Het einde van een verlengstreep (type="stop", zonder tekst) is geen lettergreep; een extend zonder type wel een streep.
  const ext = readMusicXml(`<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><lyric number="1"><syllabic>single</syllabic><text>ah</text><extend type="start"/></lyric></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><lyric number="1"><extend type="stop"/></lyric></note>
</measure></part></score-partwise>`);
  check("verlengstreep lezen", ext.parts[0].notes.map((n) => n.lyric ?? null), ["ah_", null]);
}

// Drums (stap 9): hihat op elke tel (de laatste open), snare op 2 en 4, bassdrum een halve op 1; in G (de
// percussiebalk heeft geen voortekening). Stem 1 de handen, stem 2 de voeten met een halve rust erachter.
const drumPart: XmlPartIn = {
  id: "d",
  name: "Drums",
  score: { staff: "drums" },
  notes: [nt("k", 36, 0, 2), nt("h0", 42, 0, 1), nt("h1", 42, 1, 1), nt("h2", 42, 2, 1), nt("h3", 46, 3, 1), nt("s1", 38, 1, 1), nt("s3", 38, 3, 1)],
};
xml = writeMusicXml(song([drumPart], G));
const drumSummary = (x: string) =>
  [...x.matchAll(/<note[ >][\s\S]*?<\/note>/g)].map(([n]) =>
    [
      n.includes("<chord/>") ? "+" : "",
      n.includes("<rest") ? "rest" : `${tag(n, "display-step")}${tag(n, "display-octave")}`,
      tag(n, "duration"),
      n.match(/<instrument id="([^"]+)"\/>/)?.[1] ?? "",
      tag(n, "notehead") ?? "",
      n.includes("<open/>") ? "open" : "",
      `v${tag(n, "voice")}`,
    ].filter(Boolean).join(" "),
  );
check("drums: percussiesleutel", xml.includes("<clef><sign>percussion</sign><line>2</line></clef>"), true);
check("drums: geen voortekening, ook in G", xml.includes("<key><fifths>0</fifths></key>"), true);
check("drums: noten", drumSummary(xml), [
  "G5 48 P1-I43 x v1",
  "C5 48 P1-I39 v1",
  "+ G5 48 P1-I43 x v1",
  "G5 48 P1-I43 x v1",
  "C5 48 P1-I39 v1",
  "+ G5 48 P1-I47 x open v1",
  "F4 96 P1-I37 v2",
  "rest 96 v2",
]);
check(
  "drums: instrumenten op kanaal 10",
  xml.includes(
    '<score-part id="P1"><part-name>Drums</part-name>' +
      '<score-instrument id="P1-I37"><instrument-name>Bass Drum</instrument-name></score-instrument>' +
      '<score-instrument id="P1-I39"><instrument-name>Snare</instrument-name></score-instrument>' +
      '<score-instrument id="P1-I43"><instrument-name>Closed Hi-Hat</instrument-name></score-instrument>' +
      '<score-instrument id="P1-I47"><instrument-name>Open Hi-Hat</instrument-name></score-instrument>' +
      '<midi-instrument id="P1-I37"><midi-channel>10</midi-channel><midi-unpitched>37</midi-unpitched></midi-instrument>',
  ),
  true,
);
read = readMusicXml(xml);
const drumBrief = (ns: XmlNote[]) => ns.map((n) => [n.pitch, n.start, n.length]);
check("drums: heen en terug", [drumBrief(read.parts[0].notes), read.parts[0].score], [
  [[36, 0, 2], [42, 0, 1], [38, 1, 1], [42, 1, 1], [42, 2, 1], [38, 3, 1], [46, 3, 1]],
  { staff: "drums" },
]);
// Flam, ghost note en roll op de snare (notatielijst 3 stap 3): tel 1 gewoon; tel 2 een flam (zachte slag 50 een 64ste
// ervoor, de slag 100); tel 3 een ghost note (30); tel 4 een roll van acht 32sten. Op papier vier kwarten (48): de
// voorslag als achtste met een streepje zonder duur, de ghost note met haakjes, de roll met drie strepen.
const gestPart: XmlPartIn = {
  id: "d",
  name: "Drums",
  score: { staff: "drums" },
  notes: [
    nt("a", 38, 0, 1),
    nt("g", 38, 0.9375, 0.0625, { vel: 50 }),
    nt("b", 38, 1, 1, { vel: 100 }),
    nt("c", 38, 2, 1, { vel: 30 }),
    ...Array.from({ length: 8 }, (_, k) => nt(`r${k}`, 38, 3 + k * 0.125, 0.125)),
  ],
};
xml = writeMusicXml(song([gestPart], C));
const gestSummary = (x: string) =>
  [...x.matchAll(/<note[ >][\s\S]*?<\/note>/g)].map(([n]) =>
    [
      n.includes("<grace") ? "grace" : "",
      `${tag(n, "display-step")}${tag(n, "display-octave")}`,
      tag(n, "duration") ?? "",
      n.match(/<notehead parentheses="yes">([^<]*)</)?.[1] ? `(${n.match(/<notehead parentheses="yes">([^<]*)</)![1]})` : "",
      n.match(/<tremolo type="single">(\d)</)?.[1] ? `trem${n.match(/<tremolo type="single">(\d)</)![1]}` : "",
    ].filter(Boolean).join(" "),
  );
check("drums: flam, ghost en roll geschreven", gestSummary(xml), ["C5 48", "grace C5", "C5 48", "C5 48 (normal)", "C5 48 trem3"]);
read = readMusicXml(xml);
// Terug: de voorslag 0,55 x 100 = 55 een 64ste voor tel 2, de ghost note 30 (uit dynamics 33,33), acht 32sten van 90.
check("drums: flam, ghost en roll terug", [...read.parts[0].notes].sort((x, y) => x.start - y.start).map((n) => [n.start, n.length, n.vel]), [
  [0, 1, 90], [0.9375, 0.0625, 55], [1, 1, 100], [2, 1, 30],
  ...Array.from({ length: 8 }, (_, k) => [3 + k * 0.125, 0.125, 90]),
]);
// Een ghost note met haakjes uit een ander programma (zonder dynamics) wordt zacht.
const ghostIn = readMusicXml(`<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>Kit</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><clef><sign>percussion</sign></clef></attributes>
<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><voice>1</voice><notehead parentheses="yes">normal</notehead></note>
</measure></part></score-partwise>`);
check("drums: haakjes zonder dynamics", ghostIn.parts[0].notes.map((n) => [n.pitch, n.vel]), [[38, 30]]);

// Zonder instrumenten (een eenvoudig programma): de klank volgt uit de plek. F4 bassdrum, C5 snare, G5 hihat, A5 crash.
const handDrums = `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>Kit</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
<note><unpitched><display-step>A</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><voice>1</voice><notehead>x</notehead></note>
<note><chord/><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><voice>1</voice></note>
<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><voice>1</voice></note>
<note><unpitched><display-step>G</display-step><display-octave>5</display-octave></unpitched><duration>2</duration><voice>1</voice><notehead>x</notehead></note>
</measure></part></score-partwise>`;
read = readMusicXml(handDrums);
check("drums lezen zonder instrumenten", [drumBrief(read.parts[0].notes), read.parts[0].score], [[[36, 0, 1], [49, 0, 1], [38, 1, 1], [42, 2, 2]], { staff: "drums" }]);

// Waarschuwingsvoorteken: F#4 (gespeld als F) in maat 1, F4 in maat 2: het herstellingsteken tussen haakjes.
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 66, 0, 1, { spell: 3 }), nt("b", 65, 4, 1)] }], C, 2));
check("waarschuwingsvoorteken", xml.match(/<accidental[^>]*>[a-z-]+<\/accidental>/g), ["<accidental>sharp</accidental>", '<accidental cautionary="yes" parentheses="yes">natural</accidental>']);

// Schuine strepen: C4 en E4 op tel 1 en D4 op tel 2 als strepen (de toonhoogte blijft in het bestand), F4 gewoon.
xml = writeMusicXml(song([{ id: "p", name: "Gtr", notes: [nt("a", 60, 0, 1, { slash: true }), nt("b", 64, 0, 1, { slash: true }), nt("c", 62, 1, 1, { slash: true }), nt("d", 65, 2, 2)] }]));
check("strepen: drie slash-koppen, toonhoogtes erbij", [xml.match(/<notehead>slash<\/notehead>/g)?.length, summary(xml).slice(0, 4)], [3, ["C4 48 quarter", "+ E4 48 quarter", "D4 48 quarter", "F4 96 half"]]);
read = readMusicXml(xml);
check("strepen terug", read.parts[0].notes.map((n) => [n.pitch, n.start, n.slash ?? false]), [[60, 0, true], [64, 0, true], [62, 1, true], [65, 2, false]]);

// Voorteken per noot (notatielijst 3 stap 4). Schrijven, in C, een maat: F#4 (kruis, verborgen), F#4 (geen teken: de
// maat heeft het kruis al), G4 met show (<accidental>natural</accidental>), A4 tussen haakjes.
const accOf = (x: string) =>
  [...x.matchAll(/<note[ >][\s\S]*?<\/note>/g)].map(([m]) => {
    const a = m.match(/<accidental([^>]*)>([^<]*)<\/accidental>/);
    return a ? `${a[2]}${a[1].includes('parentheses="yes"') ? "()" : ""}` : "-";
  });
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 66, 0, 1, { spell: 3, accShow: "hide" }), nt("b", 66, 1, 1, { spell: 3 }), nt("c", 67, 2, 1, { accShow: "show" }), nt("d", 69, 3, 1, { accShow: "paren" })] }]));
check("voortekens per noot geschreven", accOf(xml), ["-", "-", "natural", "natural()"]);
read = readMusicXml(xml);
check("voortekens per noot terug", read.parts[0].notes.map((n) => n.accShow ?? ""), ["hide", "", "show", "paren"]);
// Uit een ander programma: een kruis op de tweede F# (hoeft niet: show), een herstellingsteken zonder print-object
// (verborgen F natuurlijk na F#: hide), een kruis tussen haakjes waar de regels er geen zetten (paren), en een
// gewoon verplicht teken (niets).
read = readMusicXml(`<score-partwise><part-list><score-part id="P"><part-name>K</part-name></score-part></part-list><part id="P"><measure number="1">
<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental></note>
<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental></note>
<note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><accidental print-object="no">natural</accidental></note>
<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><accidental parentheses="yes">sharp</accidental></note>
</measure></part></score-partwise>`);
check("voortekens uit een ander programma", read.parts[0].notes.map((n) => n.accShow ?? ""), ["", "show", "hide", "paren"]);

// Een boog naar een nieuwe toonsoort (3/4, C, vanaf maat 2 G): beide delen zijn A-flat 4.
xml = writeMusicXml({ title: "T", bars: [0, 3].map((st) => ({ start: st, len: 3, num: 3, den: 4 })), keyAt: (x) => (x >= 3 ? G : C), tempos: [{ q: 0, bpm: 120 }], parts: [{ id: "p", name: "K", notes: [nt("a", 68, 2, 2)] }] });
check("boog naar G houdt Ab", [...xml.matchAll(/<step>(\w)<\/step>(?:<alter>(-?\d)<\/alter>)?<octave>(\d)<\/octave>/g)].map((m) => m.slice(1).join("")), ["A-14", "A-14"]);

// Unisono: twee gelijke noten in één akkoord (gitaar, E4 open op snaar 1 en vijfde fret op snaar 2) houden elk hun
// eigen boog, ook als de vervolgnoten in een andere volgorde staan. De ene noot op snaar 2 is niet gebonden; in maat 2
// klinkt daarnaast een nieuwe E4 op snaar 2. E4 = 64, letter 2.
const uni = (body2: string) => readMusicXml(`<score-partwise><part-list><score-part id="G"><part-name>Gtr</part-name></score-part></part-list><part id="G">
  <measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><notations><tied type="start"/><technical><string>1</string><fret>0</fret></technical></notations></note>
    <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><notations><tied type="start"/><technical><string>2</string><fret>5</fret></technical></notations></note></measure>
  <measure number="2">${body2}</measure></part></score-partwise>`).parts[0].notes;
const stopOn = (str: number, fret: number, chord = false) => `<note>${chord ? "<chord/>" : ""}<pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/><notations><tied type="stop"/><technical><string>${str}</string><fret>${fret}</fret></technical></notations></note>`;
check("lezen: unisono, elk zijn boog", brief(uni(stopOn(2, 5) + stopOn(1, 0, true))), [[64, 0, 6, 2, "1/0"], [64, 0, 6, 2, "2/5"]]);
check("lezen: unisono, zelfde volgorde", brief(uni(stopOn(1, 0) + stopOn(2, 5, true))), [[64, 0, 6, 2, "1/0"], [64, 0, 6, 2, "2/5"]]);
// Zonder snaar: de eerste open noot eerst, de tweede vervolgnoot hoort bij de tweede.
const bare = (body2: string) => uni(body2).map((n) => [n.start, n.length]);
check("lezen: unisono zonder snaar", bare(`<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/></note><note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/></note>`), [[0, 6], [0, 6]]);
// Beide gebonden, plus een nieuwe aanslag op dezelfde toon die er eerst staat: die blijft een eigen noot.
check("lezen: nieuwe aanslag naast de boog", brief(uni(`<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><notations><technical><string>2</string><fret>5</fret></technical></notations></note>` + stopOn(1, 0, true) + stopOn(2, 5, true))), [[64, 0, 6, 2, "1/0"], [64, 0, 6, 2, "2/5"], [64, 4, 2, 2, "2/5"]]);
// Rondgang: twee gelijke E4's van tel 3 tot over de maatstreep (4 tellen) blijven twee noten van 4 tellen.
xml = writeMusicXml(song([{ id: "p", name: "Keys", notes: [nt("a", 64, 2, 4), nt("b", 64, 2, 4)] }], C, 2));
check("rondgang: unisono over de maatstreep", readMusicXml(xml).parts[0].notes.map((n) => [n.pitch, n.start, n.length]), [[64, 2, 4], [64, 2, 4]]);

if (failures) {
  console.log(`\nmusicxml: ${failures} FOUT`);
  process.exit(1);
}
console.log("musicxml: alles klopt");
