// Harde feiten over een toonsoort. Geen sfeerbeschrijving: dingen die je kunt
// natellen en waar je op de gitaar iets aan hebt.

import { Key, scaleSpelling, noteName, parseNote, diatonicChords } from "./theory";
import { hasOpenShape } from "./chords";

export interface Signature {
  count: number;
  type: "sharps" | "flats" | "none";
  notes: string[];
}

export interface CapoTip {
  fret: number;
  playAs: Key;
}

export interface KeyFacts {
  signature: Signature;
  /** De toonsoort met dezelfde noten, maar een ander zwaartepunt. */
  relative: Key;
  /** Dezelfde grondtoon, andere modus. */
  parallel: Key;
  /** Hoeveel van de zeven akkoorden een open greep hebben. */
  openChords: number;
  openChordNames: string[];
  capo: CapoTip[];
}

/** Toonsoorten die op gitaar prettig liggen dankzij hun open akkoorden. */
const FRIENDLY_MAJOR = ["C", "G", "D", "A", "E"];
const FRIENDLY_MINOR = ["A", "E", "D", "B"];

export function keySignature(key: Key): Signature {
  const spelled = scaleSpelling(key);
  const sharps = spelled.filter((n) => n.includes("#"));
  const flats = spelled.filter((n) => n.includes("b"));
  if (sharps.length) return { count: sharps.length, type: "sharps", notes: sharps };
  if (flats.length) return { count: flats.length, type: "flats", notes: flats };
  return { count: 0, type: "none", notes: [] };
}

function shift(key: Key, semitones: number, mode: Key["mode"]): Key {
  const pc = ((parseNote(key.tonic) ?? 0) + semitones + 12) % 12;
  return { tonic: noteName(pc, { tonic: key.tonic, mode }), mode };
}

export function keyFacts(key: Key): KeyFacts {
  const relative = key.mode === "major" ? shift(key, -3, "minor") : shift(key, 3, "major");
  const parallel: Key = { tonic: key.tonic, mode: key.mode === "major" ? "minor" : "major" };

  const chords = diatonicChords(key).map((d) => {
    const name = noteName(d.root, key);
    return d.quality === "min" ? name + "m" : d.quality === "dim" ? name + "dim" : name;
  });
  const openChordNames = chords.filter(hasOpenShape);

  // Een capo verlaagt wat je speelt: klinkende toonsoort = greeptoonsoort + fret.
  const friendly = key.mode === "major" ? FRIENDLY_MAJOR : FRIENDLY_MINOR;
  const capo: CapoTip[] = [];
  // Een toonsoort die zelf al makkelijk ligt heeft geen capo-advies nodig.
  const needsCapo = !friendly.includes(key.tonic);
  if (needsCapo) {
    for (let fret = 1; fret <= 7; fret++) {
      const played = shift(key, -fret, key.mode);
      if (friendly.includes(played.tonic)) capo.push({ fret, playAs: played });
    }
  }

  return {
    signature: keySignature(key),
    relative,
    parallel,
    openChords: openChordNames.length,
    openChordNames,
    capo: capo.slice(0, 2),
  };
}
