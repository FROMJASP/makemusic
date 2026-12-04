// Guitar Pro (stap 4 van docs/notatie.md): lezen en schrijven via alphaTab (MPL-2.0, ongewijzigd, lui geladen; staat in
// THIRD-PARTY-LICENSES.md). Er is geen openbare specificatie van Guitar Pro; alphaTab leest GP3 tot GP5 (binair), GP6
// (.gpx) en GP7/GP8 (.gp, een zip met score.gpif) en schrijft GP7. Lezen zet het model van alphaTab om naar dezelfde
// parts als MusicXML (musicxml.ts), zodat het importeren één weg heeft. Schrijven gaat via ons eigen MusicXML: alphaTab
// leest het en schrijft GP7; een notenbalk met een TAB-balk eronder wordt daarbij één gitaarbalk met beide weergaven,
// zoals Guitar Pro hem zelf maakt. Controles: scripts/verify-gp.ts (in verify:theory), met de hand uitgeschreven.

import * as at from "@coderline/alphatab";
import { TUNINGS } from "../tunings";
import { keyOfFifths, type XmlNote, type XmlOut } from "./musicxml";
import type { TrackScore } from "./score";

/** De regels liedtekst van een slag (alphaTab: een per couplet) als `lyric` en `verses`. */
function lyricsOf(lines: (string | null | undefined)[]): { lyric?: string; verses?: (string | null)[] } {
  const t = lines.map((l) => l?.trim() || null);
  while (t.length && !t[t.length - 1]) t.pop();
  return { ...(t[0] ? { lyric: t[0] } : {}), ...(t.length > 1 ? { verses: t.slice(1) } : {}) };
}
import { FLAM_Q, GHOST_VEL } from "./drums";
import { stringPitches } from "./tab";

const TICKS = 960;
/** Aanslag per dynamiek van alphaTab (PPP tot FFF; de rest valt terug op 90). */
const VEL = [16, 33, 49, 64, 80, 96, 112, 127];
const q6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Een Guitar Pro-bestand als parts (noten in kwartnoten vanaf het begin, tab per noot, stemming en capo). */
export function readGuitarPro(bytes: Uint8Array): XmlOut {
  const settings = new at.Settings();
  const score = at.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  const out: XmlOut = { title: score.title || undefined, bpm: score.tempo || undefined, meters: [], keys: [], parts: [] };
  score.masterBars.forEach((mb, i) => {
    const prev = i ? score.masterBars[i - 1] : null;
    if (!prev || prev.timeSignatureNumerator !== mb.timeSignatureNumerator || prev.timeSignatureDenominator !== mb.timeSignatureDenominator)
      out.meters.push({ bar: i, num: mb.timeSignatureNumerator, den: mb.timeSignatureDenominator });
    const key = keyOfFifths(Number(mb.keySignature), Number(mb.keySignatureType) === 1 ? "minor" : "major");
    const last = out.keys[out.keys.length - 1];
    if (!last || last.key.tonic !== key.tonic || last.key.mode !== key.mode) out.keys.push({ bar: i, key });
  });
  let seq = 0;
  for (const track of score.tracks) {
    // Drums: alphaTab geeft van een drumnoot de GM-noot van zijn klank als `realValue` (stap 9 van docs/notatie.md).
    const perc = track.staves.some((s) => s.isPercussion);
    const notes: XmlNote[] = [];
    const mine = new Map<unknown, XmlNote>();
    let tabStaff: (typeof track.staves)[number] | null = null;
    for (const staff of track.staves) {
      // Guitar Pro geeft elke balk een stemming (ook een piano); tab is het alleen als hij getoond wordt.
      const strings = !perc && staff.isStringed && staff.showTablature ? staff.tuning : [];
      if (strings.length && !tabStaff) tabStaff = staff;
      for (const bar of staff.bars)
        bar.voices.forEach((voice, vi) => {
          // Voorslagen op drums (flam): een zachte slag een 64ste voor de slag erna met dezelfde klank.
          let graces: number[] = [];
          for (const beat of voice.beats) {
            if (Number(beat.graceType) !== 0) {
              if (perc) graces.push(...beat.notes.map((n) => n.realValue));
              continue;
            }
            if (beat.isRest) continue;
            // De plek op papier: een voorslag neemt bij het afspelen tijd van de slag ervoor, niet in de notatie.
            const start = beat.absoluteDisplayStart / TICKS;
            const len = beat.displayDuration / TICKS;
            const flams = graces;
            graces = [];
            // Roll: tremolo op een drumslag wordt slagen van die waarde (8 achtsten, 16 zestienden, 32 32sten).
            const trem = perc && beat.tremoloSpeed ? 4 / Number(beat.tremoloSpeed) : 0;
            for (const n of beat.notes) {
              if (n.isDead) continue;
              // Het vervolg van een boog maakt de eerste noot langer.
              const origin = n.isTieDestination && n.tieOrigin ? mine.get(n.tieOrigin) : undefined;
              if (origin) {
                origin.length = q6(start + len - origin.start);
                mine.set(n, origin);
                continue;
              }
              const dyn = Number(n.dynamics ?? beat.dynamics);
              const x: XmlNote = {
                ...(vi > 0 ? { voice: 2 } : {}),
                id: `g${seq++}`,
                pitch: n.realValue,
                start: q6(start),
                length: q6(len),
                vel: perc && n.isGhost ? GHOST_VEL - 10 : (VEL[dyn] ?? 90),
                // Liedtekst per slag, op de bovenste noot van stem 1; "-" aan het eind laat het woord doorlopen.
                ...(vi === 0 && staff === track.staves[0] && beat.lyrics?.some((l) => l?.trim()) && n.realValue === Math.max(...beat.notes.map((m) => m.realValue))
                  ? lyricsOf(beat.lyrics)
                  : {}),
                // Een slag als schuine streep (ritme).
                ...(beat.slashed ? { slash: true } : {}),
                // alphaTab telt snaar 1 als de laagste; wij de hoogste. De fret telt vanaf de capo.
                ...(strings.length && n.string > 0 ? { tab: { s: strings.length - n.string + 1, f: n.fret } } : {}),
              };
              notes.push(x);
              mine.set(n, x);
              if (flams.includes(x.pitch)) notes.push({ id: `g${seq++}`, pitch: x.pitch, start: q6(start - FLAM_Q), length: FLAM_Q, vel: Math.max(1, Math.round(x.vel! * 0.55)), ...(vi > 0 ? { voice: 2 } : {}) });
              if (trem && trem < len - 1e-9) {
                x.length = q6(trem);
                for (let k = 1; k < Math.round(len / trem); k++) notes.push({ id: `g${seq++}`, pitch: x.pitch, start: q6(start + k * trem), length: q6(trem), vel: x.vel, ...(vi > 0 ? { voice: 2 } : {}) });
              }
            }
          }
        });
    }
    if (!notes.length) continue;
    const sc: TrackScore = {};
    if (perc) sc.staff = "drums";
    else if (tabStaff) {
      const strings = tabStaff.tuning;
      sc.staff = Math.min(...strings) < 36 ? "bassGuitar" : "guitar";
      sc.tab = "with";
      const match = TUNINGS.find((t) => JSON.stringify(stringPitches(t.id)) === JSON.stringify(strings));
      if (match) sc.tuning = match.id;
      if (tabStaff.capo) sc.capo = tabStaff.capo;
    } else if (track.staves.length > 1) sc.staff = "grand";
    out.parts.push({ name: track.name || `Track ${out.parts.length + 1}`, notes: notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch), score: sc });
  }
  return out;
}

/** Ons MusicXML als Guitar Pro 7 (.gp). */
export function writeGuitarPro(musicXml: string): Uint8Array {
  const settings = new at.Settings();
  // alphaTab leest de tekst van een lettergreep maar niet of het woord doorloopt: zet dat als "-" in de tekst, zoals je
  // het in Guitar Pro intypt ("Hap-" en dan "py").
  const xml = musicXml.replace(/<syllabic>(begin|middle)<\/syllabic><text>([^<]*)<\/text>/g, "<syllabic>$1</syllabic><text>$2-</text>");
  const score = at.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), settings);
  for (const t of score.tracks) {
    // Schuine strepen: alphaTab leest <notehead>slash</notehead> als een kop (SMuFL U+E100 tot U+E103); Guitar Pro kent
    // het als een slag met strepen.
    for (const st of t.staves)
      for (const bar of st.bars)
        for (const v of bar.voices)
          for (const beat of v.beats) {
            const isSlash = (n: (typeof beat.notes)[number]) => {
              const h = Number(n.style?.noteHead ?? 0);
              return h >= 0xe100 && h <= 0xe103;
            };
            if (beat.notes.length && beat.notes.every(isSlash)) {
              beat.slashed = true;
              for (const n of beat.notes) n.style = undefined;
            }
          }
    // Notenbalk plus TAB-balk met dezelfde noten: in Guitar Pro is dat één balk die beide toont.
    if (t.staves.length === 2 && !t.staves[0].isStringed && t.staves[1].isStringed) {
      const tab = t.staves[1];
      // Dynamiek staat in ons MusicXML bij de notenbalk: neem hem per slag over (zelfde noten, zelfde slagen).
      t.staves[0].bars.forEach((bar, bi) =>
        bar.voices.forEach((v, vi) =>
          v.beats.forEach((b, i) => {
            const other = tab.bars[bi]?.voices[vi]?.beats[i];
            if (other) other.dynamics = b.dynamics;
          }),
        ),
      );
      tab.showStandardNotation = true;
      tab.showTablature = true;
      t.staves.splice(0, 1);
      tab.index = 0;
    }
  }
  score.finish(settings);
  return new at.exporter.Gp7Exporter().export(score, settings);
}
