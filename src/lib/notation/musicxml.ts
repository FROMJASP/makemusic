// MusicXML 4.0 heen en terug (stap 4 van docs/notatie.md). Geen React; de controles staan met de hand uitgeschreven in
// scripts/verify-musicxml.ts.
//
// Schrijven: een part per spoor met MIDI-blokken, gerekend zoals de notatie-editor het tekent (buildScore: spelling,
// weergave-kwantiseren, bogen, rusten, triolen), dus wat je in de editor ziet staat in het bestand. Divisions 48 per
// kwartnoot (dekt 1/64, triolen tot 1/32 en punten). Tab als een eigen TAB-balk zoals Guitar Pro en MuseScore hem
// schrijven: dezelfde noten nog eens met <technical><string><fret>, de stemming, het aantal snaren en de capo in
// <staff-details>; de fret telt vanaf de capo, zoals in de editor.
// Lezen: score-partwise (ook uit .mxl), noten met hun spelling (`spell`), bogen worden één noot, akkoorden, backup en
// forward, meerdere balken, sleutel, voortekening, maatsoort en tempo. Versieringsnoten (grace) vallen weg.
// Drums (stap 9): een percussiebalk met <unpitched> (de plek op de balk), per klank een <instrument> met zijn GM-noot
// in <midi-unpitched> (plus een) op kanaal 10, en de kop in <notehead>. Lezen neemt de GM-noot van het instrument,
// anders de klank op die plek (drums.ts).

import { unzipSync, strFromU8 } from "fflate";
import type { Key } from "../theory";
import { TUNINGS, noteToMidi, tuningById } from "../tunings";
import type { ScoreBar } from "./rhythm";
import { buildScore, scoreSettings, type TrackScore } from "./score";
import { signatureAlters } from "./spell";
import type { StaffKind } from "./layout";
import { assignTab, defaultTuning, effectiveStaff, stringPitches, type TabPos } from "./tab";
import { parseXml, type El } from "../dawproject";
import { artMark, artTexts, dynamicsOf, DYNS, DYN_VEL, type ArtMark, type Dyn } from "./dynamics";
import type { ArtMap } from "../articulation";
import { lyricText, setVerse, syllabicOf, verseCount, verseOf } from "./lyrics";
import { drumAtStep, drumGestures, DRUM_NAMES, FLAM_Q, GHOST_VEL } from "./drums";

export const DIVISIONS = 48;
const LETTERS = "CDEFGAB";
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

export interface XmlNote {
  id: string;
  pitch: number;
  /** Kwartnoten vanaf het begin van het stuk. */
  start: number;
  length: number;
  vel?: number;
  spell?: number;
  tab?: TabPos;
  /** Stem 2 (steeltjes omlaag); zonder is het stem 1. */
  voice?: number;
  /** Articulatie (id uit de expression map van het spoor). */
  art?: string;
  /** Lettergreep; eindigt op "-" als het woord doorloopt, op "_" met een verlengstreep (lyrics.ts). */
  lyric?: string;
  /** Couplet 2 en verder. */
  verses?: (string | null)[];
  /** Als schuine streep (`<notehead>slash</notehead>`, de toonhoogte blijft in het bestand). */
  slash?: boolean;
  /** Voorteken altijd tonen, tussen haakjes of verbergen (Note.accShow). */
  accShow?: "show" | "paren" | "hide";
}

export interface XmlPartIn {
  id: string;
  name: string;
  notes: XmlNote[];
  score?: TrackScore;
  /** De expression map van het spoor: de naam van een articulatie geeft het teken. */
  artMap?: ArtMap;
}

export interface XmlIn {
  title: string;
  /** De maten van het stuk, in kwartnoten. */
  bars: ScoreBar[];
  keyAt(q: number): Key;
  /** Tempo per plek in kwartnoten (de eerste op 0). */
  tempos: { q: number; bpm: number }[];
  parts: XmlPartIn[];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const el = (tag: string, kids: string | string[] = "", attrs = "") => {
  const body = Array.isArray(kids) ? kids.join("") : kids;
  return body === "" ? `<${tag}${attrs}/>` : `<${tag}${attrs}>${body}</${tag}>`;
};

/** Kruisen (positief) of mollen (negatief) van een toonsoort. */
export const fifthsOf = (key: Key) => signatureAlters(key).reduce((a, b) => a + b, 0);

const MAJ = ["Cb", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#"];
const MIN = ["Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#", "G#", "D#", "A#"];
/** De toonsoort bij een voortekening (-7 tot 7). */
export function keyOfFifths(fifths: number, mode: string | undefined): Key {
  const f = Math.max(-7, Math.min(7, Math.round(fifths)));
  return mode === "minor" ? { tonic: MIN[f + 7], mode: "minor" } : { tonic: MAJ[f + 7], mode: "major" };
}

const DOTTED = [6, 3, 1.5, 0.75, 0.375, 0.1875, 0.09375];
const isDotted = (d: number) => DOTTED.some((v) => Math.abs(v - d) < 1e-6);
const TYPES: [number, string][] = [[4, "whole"], [2, "half"], [1, "quarter"], [0.5, "eighth"], [0.25, "16th"], [0.125, "32nd"], [0.0625, "64th"]];
const typeOf = (dur: number) => {
  const base = isDotted(dur) ? (dur * 2) / 3 : dur;
  return (TYPES.find(([v]) => Math.abs(v - base) < 1e-6) ?? TYPES[TYPES.length - 1])[1];
};
const ACC: Record<string, string> = { "#": "sharp", b: "flat", n: "natural", "##": "double-sharp", bb: "flat-flat" };
/** Lezen: andere schrijfwijzen van hetzelfde teken (MuseScore schrijft sharp-sharp, Finale soms double-flat). */
const ACC_IN: Record<string, string> = { sharp: "sharp", flat: "flat", natural: "natural", "double-sharp": "double-sharp", "sharp-sharp": "double-sharp", "flat-flat": "flat-flat", "double-flat": "flat-flat" };
const CLEF: Record<string, [string, number, number]> = {
  treble: ["G", 2, 0],
  bass: ["F", 4, 0],
  treble8vb: ["G", 2, -1],
  bass8vb: ["F", 4, -1],
  perc: ["percussion", 2, 0],
};
const NOTEHEAD: Record<string, string> = { x: "x", circleX: "circle-x", diamond: "diamond" };
const dur = (q: number) => String(Math.round(q * DIVISIONS));

const ART_XML: Partial<Record<ArtMark, string>> = { staccato: "<staccato/>", staccatissimo: "<staccatissimo/>", accent: "<accent/>", marcato: "<strong-accent/>", tenuto: "<tenuto/>" };

/** <notations> van een noot: bogen, snaar en fret, articulatie of tremolo; leeg als er niets is. */
function notationsOf(tied: string, pos: TabPos | null | undefined, mark: ArtMark | null, open = false, roll = 0): string {
  const kids = [
    tied,
    mark && ART_XML[mark] ? el("articulations", ART_XML[mark]!) : "",
    mark === "tremolo" || roll ? el("ornaments", el("tremolo", String(mark === "tremolo" ? 3 : roll), ' type="single"')) : "",
    pos ? el("technical", [el("string", String(pos.s)), el("fret", String(pos.f))]) : open ? el("technical", "<open/>") : "",
  ].join("");
  return kids ? el("notations", kids) : "";
}

/** Het hele stuk als MusicXML (score-partwise 4.0). */
export function writeMusicXml(inp: XmlIn): string {
  const parts = inp.parts.map((p, pi) => {
    const set = scoreSettings(p.score);
    const kind = effectiveStaff(p.score);
    // Drums: flams, rolls en ghost notes zoals de editor ze toont (drums.ts).
    const gest = kind === "drums" ? drumGestures(p.notes.map((n) => ({ id: n.id, pitch: n.pitch, start: n.start, length: n.length, vel: n.vel ?? 90 }))) : null;
    const shownNotes = gest ? gest.notes.map((g) => ({ ...p.notes.find((n) => n.id === g.id)!, length: g.length })) : p.notes;
    const staves = buildScore(shownNotes, inp.bars, inp.keyAt, kind, set, { voices: p.score?.voices });
    const byId = new Map(p.notes.map((n) => [n.id, n]));
    const tuning = p.score?.tuning ?? defaultTuning(p.score?.staff);
    const strings = stringPitches(tuning);
    const capo = p.score?.capo ?? 0;
    const tabOf = p.score?.tab ? assignTab(p.notes, strings, capo) : null;
    // De TAB-balk komt onder de notenbalken; zijn noten zijn die van één balk met alles erop.
    const tabStaff = tabOf ? buildScore(p.notes, inp.bars, inp.keyAt, "treble", set, { voices: p.score?.voices })[0] : null;
    // Dynamiek uit de aanslag en articulaties uit de expression map, zoals de editor ze tekent.
    const onsetVel = new Map<number, number>();
    if (p.score?.dynamics !== false)
      staves.forEach((st) =>
        st.bars.forEach((evs, bi) =>
          evs.forEach((e) => {
            if (e.cont || !e.heads.length) return;
            const q = Math.round((inp.bars[bi].start + e.at) * 1e6) / 1e6;
            // Een ghost note op drums is een zachte slag, geen ander dynamisch niveau.
            const loud = e.heads.filter((h) => !gest?.marks.get(h.id)?.ghost);
            if (!loud.length) return;
            const v = Math.max(...loud.map((h) => byId.get(h.id)?.vel ?? 90));
            onsetVel.set(q, Math.max(onsetVel.get(q) ?? 0, v));
          }),
        ),
      );
    const dyn = dynamicsOf([...onsetVel.entries()].sort((a, b) => a[0] - b[0]).map(([q, vel]) => ({ q, vel })));
    const arts = p.artMap?.arts ?? [];
    const markOf = (id: string): ArtMark | null => {
      if (!arts.length) return null;
      const a = arts.find((x) => x.id === byId.get(id)?.art) ?? arts[0];
      return artMark(a.name);
    };
    const texts = staves[0]
      ? artTexts(staves[0].bars.flatMap((evs, bi) => evs.filter((e) => e.heads.length && !e.cont && e.voice !== 2).map((e) => ({ q: inp.bars[bi].start + e.at, mark: markOf(e.heads[0].id) }))))
      : [];
    // Liedtekst per couplet: de plaats in het woord volgt uit de lettergreep ervoor (op volgorde van tijd); "_" is een
    // verlengstreep.
    const lyricOf = new Map<string, string>();
    for (let v = 1; v <= verseCount(p.notes); v++) {
      const sung = p.notes.filter((n) => verseOf(n, v)).sort((a, b) => a.start - b.start || b.pitch - a.pitch);
      sung.forEach((n, i) => {
        const l = verseOf(n, v)!;
        const xml = el("lyric", [el("syllabic", syllabicOf(i ? verseOf(sung[i - 1], v) : undefined, l)), el("text", esc(lyricText(l))), l.endsWith("_") ? "<extend/>" : ""], ` number="${v}"`);
        lyricOf.set(n.id, (lyricOf.get(n.id) ?? "") + xml);
      });
    }
    const all = tabStaff ? [...staves, tabStaff] : staves;
    const tabNo = staves.length + 1;
    const measures = inp.bars.map((b, bi) => {
      const out: string[] = [];
      const key = inp.keyAt(b.start);
      const prevKey = bi ? inp.keyAt(inp.bars[bi - 1].start) : null;
      const keyNew = !prevKey || fifthsOf(prevKey) !== fifthsOf(key) || prevKey.mode !== key.mode;
      const meterNew = !bi || inp.bars[bi - 1].num !== b.num || inp.bars[bi - 1].den !== b.den;
      const attrs: string[] = [];
      if (!bi) attrs.push(el("divisions", String(DIVISIONS)));
      // Een percussiebalk heeft geen voortekening: één keer fifths 0.
      const perc = staves[0]?.clef === "perc";
      if (keyNew && !(perc && bi)) attrs.push(el("key", perc ? el("fifths", "0") : [el("fifths", String(fifthsOf(key))), el("mode", key.mode)]));
      if (meterNew) attrs.push(el("time", [el("beats", String(b.num)), el("beat-type", String(b.den))]));
      if (!bi) {
        if (all.length > 1) attrs.push(el("staves", String(all.length)));
        staves.forEach((st, si) => {
          const [sign, line, oct] = CLEF[st.clef];
          attrs.push(el("clef", [el("sign", sign), el("line", String(line)), oct ? el("clef-octave-change", String(oct)) : ""], all.length > 1 ? ` number="${si + 1}"` : ""));
        });
        if (tabStaff) attrs.push(el("clef", [el("sign", "TAB"), el("line", "5")], ` number="${tabNo}"`));
        if (tabOf) {
          // Snaren van laag (lijn 1) naar hoog, zoals MusicXML ze telt.
          const lines = [...strings].reverse().map((m, k) => {
            const sp = midiSpelling(m);
            return el("staff-tuning", [el("tuning-step", sp.step), sp.alter ? el("tuning-alter", String(sp.alter)) : "", el("tuning-octave", String(sp.octave))], ` line="${k + 1}"`);
          });
          attrs.push(el("staff-details", [el("staff-lines", String(strings.length)), ...lines, capo ? el("capo", String(capo)) : ""], ` number="${tabNo}"`));
        }
      }
      if (attrs.length) out.push(el("attributes", attrs));
      for (const t of inp.tempos) {
        if (t.q < b.start - 1e-6 || t.q >= b.start + b.len - 1e-6) continue;
        const bpm = Math.round(t.bpm * 1000) / 1000;
        out.push(
          el(
            "direction",
            [
              el("direction-type", el("metronome", [el("beat-unit", "quarter"), el("per-minute", String(bpm))])),
              t.q > b.start + 1e-6 ? el("offset", dur(t.q - b.start)) : "",
              el("sound", "", ` tempo="${bpm}"`),
            ],
            ' placement="above"',
          ),
        );
      }
      // Dynamiek, haarspelden en pizz./arco van deze maat. Ze staan tussen de noten van de eerste stem, vlak voor de
      // noot waar ze bij horen (zo lezen alphaTab en Guitar Pro ze per slag); valt de plek midden in een noot, dan met
      // een offset vanaf die noot.
      const inBar = (q: number) => q >= b.start - 1e-6 && q < b.start + b.len - 1e-6;
      const dirStaff = all.length > 1 ? el("staff", "1") : "";
      const dirs: { q: number; kids: string[]; place: string }[] = [];
      for (const m of dyn.marks) if (inBar(m.q)) dirs.push({ q: m.q, kids: [el("direction-type", el("dynamics", `<${m.dyn}/>`))], place: "below" });
      for (const h of dyn.hairpins) {
        if (inBar(h.from)) dirs.push({ q: h.from, kids: [el("direction-type", `<wedge type="${h.kind === "cresc" ? "crescendo" : "diminuendo"}"/>`)], place: "below" });
        if (inBar(h.to)) dirs.push({ q: h.to, kids: [el("direction-type", '<wedge type="stop"/>')], place: "below" });
      }
      for (const t of texts) if (inBar(t.q)) dirs.push({ q: t.q, kids: [el("direction-type", el("words", t.text))], place: "above" });
      dirs.sort((a, c) => a.q - c.q);
      /** De tekens tot en met `until` (kwartnoten vanaf het begin van het stuk), gezien vanaf plek `from`. */
      const dirsUntil = (from: number, until: number) => {
        while (dirs.length && dirs[0].q < until + 1e-6) {
          const d = dirs.shift()!;
          const off = d.q - from > 1e-6 ? el("offset", dur(d.q - from)) : "";
          out.push(el("direction", [...d.kids, off, dirStaff], ` placement="${d.place}"`));
        }
      };
      all.forEach((st, si) => {
        if (si) out.push(el("backup", el("duration", dur(b.len))));
        const staffTag = all.length > 1 ? el("staff", String(si + 1)) : "";
        const isTab = st === tabStaff;
        // Stem 1, en als de maat een tweede stem heeft: terug naar het begin en stem 2 (voice 2, 6, ...).
        const evs = st.bars[bi];
        const second = evs.filter((e) => e.voice === 2);
        const runs: [typeof evs, string][] = [[evs.filter((e) => e.voice !== 2), String(1 + 4 * si)]];
        if (second.length) runs.push([second, String(2 + 4 * si)]);
        runs.forEach(([list, voice], ri) => {
          if (ri) out.push(el("backup", el("duration", dur(b.len))));
          for (const e of list) {
            if (si === 0 && ri === 0) dirsUntil(b.start + e.at, b.start + e.at + e.len - 1e-6);
            if (!e.heads.length) {
              out.push(
                el("note", [
                  el("rest", "", e.bar ? ' measure="yes"' : ""),
                  el("duration", dur(e.len)),
                  el("voice", voice),
                  e.bar ? "" : el("type", typeOf(e.dur)),
                  !e.bar && isDotted(e.dur) ? "<dot/>" : "",
                  e.tuplet !== undefined ? el("time-modification", [el("actual-notes", "3"), el("normal-notes", "2")]) : "",
                  staffTag,
                ]),
              );
              continue;
            }
            // Flams: de voorslagen vóór de noot (een achtste met een streepje, zonder duur).
            if (!e.cont && gest)
              e.heads
                .filter((h) => h.drum && gest.marks.get(h.id)?.flam)
                .forEach((h, j) =>
                  out.push(
                    el("note", [
                      '<grace slash="yes"/>',
                      j ? "<chord/>" : "",
                      el("unpitched", [el("display-step", LETTERS[h.spelled.letter]), el("display-octave", String(h.spelled.octave))]),
                      `<instrument id="P${pi + 1}-I${h.pitch + 1}"/>`,
                      el("voice", voice),
                      el("type", "eighth"),
                      el("stem", "up"),
                      h.drum && NOTEHEAD[h.drum.head] ? el("notehead", NOTEHEAD[h.drum.head]) : "",
                      staffTag,
                    ]),
                  ),
                );
            e.heads.forEach((h, j) => {
              const ties = [e.cont ? '<tie type="stop"/>' : "", e.tie ? '<tie type="start"/>' : ""].join("");
              const tied = [e.cont ? '<tied type="stop"/>' : "", e.tie ? '<tied type="start"/>' : ""].join("");
              const pos = isTab ? tabOf?.get(h.id) : undefined;
              const n = byId.get(h.id);
              out.push(
                el("note", [
                  j ? "<chord/>" : "",
                  h.drum
                    ? el("unpitched", [el("display-step", LETTERS[h.spelled.letter]), el("display-octave", String(h.spelled.octave))])
                    : el("pitch", [el("step", LETTERS[h.spelled.letter]), h.spelled.alter ? el("alter", String(h.spelled.alter)) : "", el("octave", String(h.spelled.octave))]),
                  el("duration", dur(e.len)),
                  ties,
                  h.drum ? `<instrument id="P${pi + 1}-I${h.pitch + 1}"/>` : "",
                  el("voice", voice),
                  el("type", typeOf(e.dur)),
                  isDotted(e.dur) ? "<dot/>" : "",
                  h.acc ? el("accidental", ACC[h.acc], h.caut ? ' cautionary="yes" parentheses="yes"' : "") : "",
                  e.tuplet !== undefined ? el("time-modification", [el("actual-notes", "3"), el("normal-notes", "2")]) : "",
                  h.slash
                    ? el("notehead", "slash")
                    : h.drum && !e.cont && gest?.marks.get(h.id)?.ghost
                      ? el("notehead", NOTEHEAD[h.drum.head] ?? "normal", ' parentheses="yes"')
                      : h.drum && NOTEHEAD[h.drum.head]
                        ? el("notehead", NOTEHEAD[h.drum.head])
                        : "",
                  staffTag,
                  notationsOf(tied, pos, j === 0 && !e.cont && !isTab ? markOf(h.id) : null, !!h.drum?.open && !e.cont, e.cont ? 0 : (gest?.marks.get(h.id)?.roll ?? 0)),
                  !e.cont && !isTab ? (lyricOf.get(h.id) ?? "") : "",
                ], n?.vel && n.vel !== 90 && !e.cont ? ` dynamics="${Math.round((n.vel / 90) * 10000) / 100}"` : ""),
              );
            });
          }
        });
      });
      return el("measure", out, ` number="${bi + 1}"`);
    });
    return el("part", measures, ` id="P${pi + 1}"`);
  });
  // Het MIDI-instrument (1 is de vleugel, 26 de staalsnarige gitaar, 34 de basgitaar), zodat een ander programma
  // het juiste geluid kiest.
  const list = inp.parts.map((p, pi) => {
    if (effectiveStaff(p.score) === "drums") {
      // Een instrument per klank, op kanaal 10 met zijn GM-noot (midi-unpitched telt vanaf 1).
      const used = [...new Set(p.notes.map((n) => n.pitch))].sort((a, b) => a - b);
      const ids = used.map((m) => `P${pi + 1}-I${m + 1}`);
      return el(
        "score-part",
        [
          el("part-name", esc(p.name)),
          ...used.map((m, k) => el("score-instrument", el("instrument-name", esc(DRUM_NAMES[m] ?? `Drum ${m}`)), ` id="${ids[k]}"`)),
          ...used.map((m, k) => el("midi-instrument", [el("midi-channel", "10"), el("midi-unpitched", String(m + 1))], ` id="${ids[k]}"`)),
        ],
        ` id="P${pi + 1}"`,
      );
    }
    const inst = p.score?.tab ? (tuningById(p.score.tuning ?? defaultTuning(p.score.staff)).instrument === "bass" ? 34 : 26) : 1;
    const id = `P${pi + 1}-I1`;
    return el(
      "score-part",
      [el("part-name", esc(p.name)), el("score-instrument", el("instrument-name", esc(p.name)), ` id="${id}"`), el("midi-instrument", el("midi-program", String(inst)), ` id="${id}"`)],
      ` id="P${pi + 1}"`,
    );
  });
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    el(
      "score-partwise",
      [
        el("work", el("work-title", esc(inp.title))),
        el("identification", el("encoding", el("software", "OhMyDAW"))),
        el("part-list", list),
        ...parts,
      ],
      ' version="4.0"',
    ) +
    "\n"
  );
}

/** Een toonhoogte als letter met kruis (voor de stemming van de snaren). */
function midiSpelling(m: number): { step: string; alter: number; octave: number } {
  const pc = ((m % 12) + 12) % 12;
  const idx = LETTER_PC.indexOf(pc);
  const letter = idx >= 0 ? idx : LETTER_PC.indexOf(pc - 1);
  return { step: LETTERS[letter], alter: idx >= 0 ? 0 : 1, octave: Math.floor(m / 12) - 1 };
}

// ------------------------------------------------------------------------------------------------ lezen

export interface XmlPartOut {
  name: string;
  notes: XmlNote[];
  score: TrackScore;
}

export interface XmlOut {
  title?: string;
  bpm?: number;
  /** Maatsoort per maat (vanaf 0) waar hij verandert. */
  meters: { bar: number; num: number; den: number }[];
  keys: { bar: number; key: Key }[];
  parts: XmlPartOut[];
}

const kid = (e: El | undefined, tag: string) => e?.c.find((c) => c.tag === tag);
const kids = (e: El | undefined, tag: string) => e?.c.filter((c) => c.tag === tag) ?? [];
/** De tekst van een element. parseXml bewaart geen tekst, dus die halen we zelf uit de bron (zie `withText`). */
const text = (e: El | undefined) => e?.a["#text"] ?? "";
const numOf = (e: El | undefined, d = 0) => {
  const v = Number(text(e));
  return Number.isFinite(v) && text(e) !== "" ? v : d;
};

/** Zet de tekst van elk blad-element in het attribuut `#text`, zodat parseXml hem bewaart. */
function withText(src: string): string {
  return src.replace(/<([A-Za-z][\w.-]*)((?:\s[^<>]*?)?)>([^<]*)<\/\1>/g, (m, tag: string, attrs: string, body: string) => {
    const t = body.trim();
    if (!t) return m;
    const q = t.replace(/&(?!(?:#x?[0-9a-f]+|[a-z]+);)/gi, "&amp;").replace(/"/g, "&quot;");
    return `<${tag}${attrs} #text="${q}"/>`;
  });
}

/** Een .mxl (zip): de partituur uit META-INF/container.xml, anders het eerste .xml/.musicxml-bestand. */
export function readMxl(zip: Uint8Array): string {
  const files = unzipSync(zip);
  const cont = files["META-INF/container.xml"];
  let path: string | undefined;
  if (cont) {
    const root = parseXml(strFromU8(cont));
    const find = (e: El): El | undefined => (e.tag === "rootfile" ? e : e.c.map(find).find(Boolean));
    path = find(root)?.a["full-path"];
  }
  path ??= Object.keys(files).find((f) => !f.startsWith("META-INF/") && /\.(xml|musicxml)$/i.test(f));
  if (!path || !files[path]) throw new Error("no score in .mxl");
  return strFromU8(files[path]);
}

const staffOfClefs = (clefs: { sign: string; oct: number }[]): StaffKind | undefined => {
  if (clefs.length >= 2) return "grand";
  const c = clefs[0];
  if (!c) return undefined;
  if (c.sign === "G") return c.oct === -1 ? "guitar" : "treble";
  if (c.sign === "F") return c.oct === -1 ? "bassGuitar" : "bass";
  if (c.sign === "percussion") return "drums";
  return undefined;
};

/** Een MusicXML-partituur (score-partwise) als noten per part. */
export function readMusicXml(src: string): XmlOut {
  const root = parseXml(withText(src));
  if (root.tag !== "score-partwise") throw new Error(root.tag === "score-timewise" ? "score-timewise is not supported" : "not MusicXML");
  const names = new Map<string, string>();
  // Drums: de GM-noot per instrument (midi-unpitched telt vanaf 1).
  const unpitched = new Map<string, number>();
  for (const sp of kids(kid(root, "part-list"), "score-part")) {
    names.set(sp.a.id, text(kid(sp, "part-name")) || sp.a.id);
    for (const mi of kids(sp, "midi-instrument")) if (kid(mi, "midi-unpitched")) unpitched.set(mi.a.id, numOf(kid(mi, "midi-unpitched")) - 1);
  }
  const title = text(kid(kid(root, "work"), "work-title")) || text(kid(root, "movement-title")) || undefined;
  const out: XmlOut = { title, meters: [], keys: [], parts: [] };

  const shownAcc: Map<XmlNote, { acc: string | null; paren: boolean }>[] = [];
  // De maten zoals het eerste part ze heeft (een opmaat is korter).
  const measures: { start: number; len: number }[] = [];
  kids(root, "part").forEach((part, pi) => {
    let divisions = 1;
    let mStart = 0;
    let meterLen = 4;
    const notes: XmlNote[] = [];
    const clefs = new Map<number, { sign: string; oct: number }>();
    let tuningLines: number[] = [];
    let capo = 0;
    let seq = 0;
    // Wachtende bogen per toonhoogte en stem.
    // Open bogen per balk, stem en toon. Een rij: bij unisono (twee gelijke noten in een akkoord) heeft elke noot zijn eigen boog.
    const open = new Map<string, XmlNote[]>();
    // Voorslagen (drums) die op de volgende noot wachten, en die van de noot die nu gelezen wordt.
    let upcoming: number[] = [];
    let graces: number[] = [];
    const staffOf = new Map<XmlNote, number>();
    // Het voorteken zoals het bestand het toont (alleen getoonde, met of zonder haakjes); zie settleAccidentals.
    const printed = new Map<XmlNote, { acc: string | null; paren: boolean }>();
    // De eerste stem die op een balk voorkomt is stem 1, elke andere stem 2.
    const firstVoice = new Map<number, string>();
    // Dynamiektekens met hun plek; ze geven de aanslag als de noten er zelf geen hebben (ander programma).
    const dynMarks: { q: number; dyn: Dyn }[] = [];
    let noteDyn = false;
    kids(part, "measure").forEach((m, mi) => {
      let pos = mStart;
      let far = mStart;
      let lastStart = mStart;
      for (const c of m.c) {
        if (c.tag === "attributes") {
          const dv = numOf(kid(c, "divisions"));
          if (dv > 0) divisions = dv;
          const k = kid(c, "key");
          if (k && kid(k, "fifths") && pi === 0) {
            const key = keyOfFifths(numOf(kid(k, "fifths")), text(kid(k, "mode")) || undefined);
            const last = out.keys[out.keys.length - 1];
            if (!last || last.key.tonic !== key.tonic || last.key.mode !== key.mode) out.keys.push({ bar: mi, key });
          }
          const t = kid(c, "time");
          if (t && kid(t, "beats")) {
            const num = numOf(kid(t, "beats"), 4);
            const den = numOf(kid(t, "beat-type"), 4);
            meterLen = (num * 4) / den;
            if (pi === 0) out.meters.push({ bar: mi, num, den });
          }
          for (const cl of kids(c, "clef")) clefs.set(Number(cl.a.number ?? 1), { sign: text(kid(cl, "sign")), oct: numOf(kid(cl, "clef-octave-change")) });
          const sd = kid(c, "staff-details");
          if (sd) {
            const tl = kids(sd, "staff-tuning")
              .sort((a, b) => Number(a.a.line) - Number(b.a.line))
              .map((st) => noteToMidi(`${text(kid(st, "tuning-step"))}${"#".repeat(Math.max(0, numOf(kid(st, "tuning-alter"))))}${"b".repeat(Math.max(0, -numOf(kid(st, "tuning-alter"))))}${numOf(kid(st, "tuning-octave"))}`) ?? 0);
            if (tl.length) tuningLines = tl;
            if (kid(sd, "capo")) capo = numOf(kid(sd, "capo"));
          }
        } else if (c.tag === "direction") {
          for (const dt of kids(c, "direction-type"))
            for (const dy of kids(dt, "dynamics")) {
              const name = dy.c.map((x) => x.tag).find((t) => /^(p+|f+|mp|mf)$/.test(t));
              if (!name) continue;
              const d: Dyn = name === "mp" || name === "mf" ? name : name[0] === "p" ? (name.length > 1 ? "pp" : "p") : name.length > 1 ? "ff" : "f";
              if (DYNS.includes(d)) dynMarks.push({ q: pos + numOf(kid(c, "offset")) / divisions, dyn: d });
            }
          const s = kid(c, "sound");
          if (s?.a.tempo && out.bpm === undefined && pi === 0) out.bpm = Number(s.a.tempo);
        } else if (c.tag === "sound") {
          if (c.a.tempo && out.bpm === undefined && pi === 0) out.bpm = Number(c.a.tempo);
        } else if (c.tag === "backup") {
          pos -= numOf(kid(c, "duration")) / divisions;
        } else if (c.tag === "forward") {
          pos += numOf(kid(c, "duration")) / divisions;
          far = Math.max(far, pos);
        } else if (c.tag === "note") {
          // Een voorslag op een drumnoot is een flam: hij wordt een zachte slag vlak voor de noot erna met dezelfde klank.
          // Andere versieringsnoten vallen weg.
          if (kid(c, "grace")) {
            const ug = kid(c, "unpitched");
            const gl = LETTERS.indexOf(text(kid(ug, "display-step")).toUpperCase());
            if (ug && gl >= 0) upcoming.push(unpitched.get(kid(c, "instrument")?.a.id ?? "") ?? drumAtStep(numOf(kid(ug, "display-octave"), 4) * 7 + gl - 30));
            continue;
          }
          if (kid(c, "cue")) continue;
          const d = numOf(kid(c, "duration")) / divisions;
          const chord = !!kid(c, "chord");
          if (!chord) {
            graces = upcoming;
            upcoming = [];
          }
          const start = chord ? lastStart : pos;
          if (!chord) {
            lastStart = pos;
            pos += d;
            far = Math.max(far, pos);
          }
          const p = kid(c, "pitch");
          const un = kid(c, "unpitched");
          if (!p && !un) continue;
          const step = text(kid(p ?? un, p ? "step" : "display-step")).toUpperCase();
          const letter = LETTERS.indexOf(step);
          if (letter < 0) continue;
          const alter = p ? Math.round(numOf(kid(p, "alter"))) : 0;
          const octave = numOf(kid(p ?? un, p ? "octave" : "display-octave"), 4);
          // Een drumnoot: de GM-noot van zijn instrument, anders de klank op die plek van de balk (0 is E4).
          const pitch = p ? (octave + 1) * 12 + LETTER_PC[letter] + alter : (unpitched.get(kid(c, "instrument")?.a.id ?? "") ?? drumAtStep(octave * 7 + letter - 30));
          const voice = text(kid(c, "voice")) || "1";
          const staffNo = numOf(kid(c, "staff"), 1);
          if (!firstVoice.has(staffNo)) firstVoice.set(staffNo, voice);
          const second = firstVoice.get(staffNo) !== voice;
          const ties = kids(c, "tie").map((t) => t.a.type);
          const tech = kid(kid(c, "notations"), "technical");
          const s = numOf(kid(tech, "string"), 0);
          const f = numOf(kid(tech, "fret"), -1);
          const tk = `${staffNo}:${voice}:${pitch}`;
          const q = (x: number) => Math.round(x * 1e6) / 1e6;
          if (ties.includes("stop")) {
            // De open noot die precies hier ophoudt; bij unisono die op dezelfde snaar, anders de eerste.
            const row = open.get(tk) ?? [];
            const fits = row.filter((x) => Math.abs(x.start + x.length - start) < 1e-6);
            const prev = (s > 0 ? fits.find((x) => x.tab?.s === s) : undefined) ?? fits.find((x) => !(s > 0 && x.tab && x.tab.s !== s)) ?? fits[0];
            if (prev) {
              prev.length = q(prev.length + d);
              if (!ties.includes("start")) open.set(tk, row.filter((x) => x !== prev));
              continue;
            }
          }
          const dyn = Number(c.a.dynamics);
          if (c.a.dynamics !== undefined) noteDyn = true;
          // Liedtekst per couplet (number, anders de volgorde); begin en middle lopen door naar de volgende lettergreep,
          // een extend (niet het einde ervan) is een verlengstreep.
          let sung: { lyric?: string; verses?: (string | null)[] } = {};
          kids(c, "lyric").forEach((ly, li) => {
            const v = Number.parseInt(ly.a.number ?? "", 10) > 0 ? Number.parseInt(ly.a.number!, 10) : li + 1;
            const t = kids(ly, "text").map(text).join("").trim();
            if (!t || v > 12) return;
            const syl = text(kid(ly, "syllabic"));
            const ext = kid(ly, "extend");
            const tail = syl === "begin" || syl === "middle" ? "-" : ext && ext.a.type !== "stop" ? "_" : "";
            sung = setVerse(sung, v, `${t}${tail}`);
          });
          const n: XmlNote = {
            id: `x${pi}.${seq++}`,
            pitch,
            start: q(start),
            length: q(d),
            vel: Number.isFinite(dyn) && dyn > 0 ? Math.max(1, Math.min(127, Math.round((dyn / 100) * 90))) : 90,
            ...(p ? { spell: letter } : {}),
            ...(s > 0 && f >= 0 ? { tab: { s, f } } : {}),
            ...(second ? { voice: 2 } : {}),
            ...sung,
            ...(text(kid(c, "notehead")) === "slash" ? { slash: true } : {}),
          };
          if (un) {
            // Ghost note: een kop tussen haakjes zonder eigen aanslag is een zachte slag.
            if (kid(c, "notehead")?.a.parentheses === "yes" && c.a.dynamics === undefined) n.vel = GHOST_VEL - 10;
            const gi = graces.indexOf(pitch);
            if (gi >= 0) {
              graces.splice(gi, 1);
              const fl: XmlNote = { id: `x${pi}.${seq++}`, pitch, start: q(start - FLAM_Q), length: FLAM_Q, vel: Math.max(1, Math.round((n.vel ?? 90) * 0.55)), ...(second ? { voice: 2 } : {}) };
              notes.push(fl);
              staffOf.set(fl, staffNo);
            }
            // Roll: tremolostrepen op een drumnoot worden slagen (1 achtsten, 2 zestienden, 3 32sten) over de lengte.
            const trem = kid(kid(kid(c, "notations"), "ornaments"), "tremolo");
            const strokes = trem && (trem.a.type ?? "single") === "single" ? Math.round(numOf(trem, 3)) : 0;
            if (strokes > 0) {
              const step = [0.5, 0.25, 0.125][Math.min(3, strokes) - 1];
              const count = Math.max(1, Math.round(d / step));
              if (count > 1) {
                n.length = step;
                for (let k = 1; k < count; k++) {
                  const r: XmlNote = { ...n, id: `x${pi}.${seq++}`, start: q(start + k * step) };
                  delete r.verses;
                  delete r.lyric;
                  notes.push(r);
                  staffOf.set(r, staffNo);
                }
              }
            }
          }
          notes.push(n);
          staffOf.set(n, staffNo);
          if (p) {
            const ac = kid(c, "accidental");
            const shown = ac && ac.a["print-object"] !== "no" ? (ACC_IN[text(ac)] ?? null) : null;
            printed.set(n, { acc: shown, paren: !!shown && (ac?.a.parentheses === "yes" || ac?.a.bracket === "yes") });
          }
          if (ties.includes("start")) open.set(tk, [...(open.get(tk) ?? []), n]);
        }
      }
      // Een lege of onvolledige maat (opmaat) duurt wat erin stond; een lege maat de maatsoort.
      const next = far > mStart + 1e-9 ? far : mStart + meterLen;
      if (pi === 0) measures.push({ start: mStart, len: next - mStart });
      mStart = next;
    });
    if (!noteDyn && dynMarks.length) {
      dynMarks.sort((a, b) => a.q - b.q);
      for (const n of notes) {
        const m = [...dynMarks].reverse().find((x) => x.q <= n.start + 1e-6);
        if (m) n.vel = DYN_VEL[m.dyn];
      }
    }
    // Een TAB-balk naast een notenbalk: zijn snaar en fret gaan naar dezelfde noot op de notenbalk.
    const tabStaves = new Set([...clefs.entries()].filter(([, v]) => v.sign === "TAB").map(([k]) => k));
    let kept = notes;
    if (tabStaves.size) {
      const onTab = notes.filter((n) => tabStaves.has(staffOf.get(n) ?? 1));
      const onStaff = notes.filter((n) => !tabStaves.has(staffOf.get(n) ?? 1));
      if (onStaff.length) {
        for (const t of onTab) {
          const m = onStaff.find((n) => !n.tab && n.pitch === t.pitch && Math.abs(n.start - t.start) < 1e-6);
          if (m && t.tab) m.tab = t.tab;
          if (m && t.lyric && !m.lyric) m.lyric = t.lyric;
          if (m && t.verses && !m.verses) m.verses = t.verses;
        }
        kept = onStaff;
      } else kept = onTab;
    }
    const staff = staffOfClefs([...clefs.entries()].filter(([, v]) => v.sign !== "TAB").sort((a, b) => a[0] - b[0]).map(([, v]) => v));
    const score: TrackScore = {};
    if (staff) score.staff = staff;
    if (kept.some((n) => n.tab)) {
      score.tab = "with";
      const strings = [...tuningLines].reverse();
      const match = TUNINGS.find((t) => JSON.stringify(stringPitches(t.id)) === JSON.stringify(strings));
      if (match) score.tuning = match.id;
      if (capo) score.capo = capo;
    }
    out.parts.push({ name: names.get(part.a.id) ?? `Part ${pi + 1}`, notes: kept.sort((a, b) => a.start - b.start || a.pitch - b.pitch), score });
    shownAcc.push(printed);
  });
  out.parts.forEach((part, i) => settleAccidentals(part, shownAcc[i], out, measures));
  return out;
}

/**
 * Een voorteken in het bestand dat onze regels anders zetten wordt een eigen keuze (`accShow`): getoond waar wij er geen
 * zetten is "show", tussen haakjes waar wij er geen of een zonder haakjes zetten is "paren", geen waar wij er een zetten
 * is "hide". Rekent met buildScore zoals de editor en de schrijver.
 */
function settleAccidentals(part: XmlPartOut, printed: Map<XmlNote, { acc: string | null; paren: boolean }>, out: XmlOut, measures: { start: number; len: number }[]) {
  if (!printed.size || !measures.length) return;
  const meters = out.meters.length ? out.meters : [{ bar: 0, num: 4, den: 4 }];
  const bars: ScoreBar[] = measures.map((m, bi) => {
    const mt = [...meters].reverse().find((x) => x.bar <= bi) ?? meters[0];
    return { start: m.start, len: m.len, num: mt.num, den: mt.den };
  });
  const keyAt = (q: number) => {
    const bi = bars.findIndex((b) => q < b.start + b.len - 1e-9);
    const k = [...out.keys].reverse().find((x) => x.bar <= (bi < 0 ? bars.length - 1 : bi));
    return k?.key ?? out.keys[0]?.key ?? keyOfFifths(0, "major");
  };
  const byId = new Map(part.notes.map((n) => [n.id, n]));
  const staves = buildScore(part.notes, bars, keyAt, effectiveStaff(part.score), scoreSettings(part.score), { voices: part.score.voices });
  for (const st of staves) {
    if (st.clef === "perc") continue;
    for (const bar of st.bars)
      for (const e of bar) {
        if (e.cont) continue;
        for (const h of e.heads) {
          const n = byId.get(h.id);
          const pr = n && printed.get(n);
          if (!n || !pr || h.slash) continue;
          const ours = h.acc ? ACC[h.acc] : null;
          if (!pr.acc) {
            if (ours) n.accShow = "hide";
          } else if (pr.paren) {
            if (!(ours === pr.acc && h.caut)) n.accShow = "paren";
          } else if (!(ours === pr.acc && !h.caut)) n.accShow = "show";
        }
      }
  }
}
