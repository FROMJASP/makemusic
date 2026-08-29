// Constraints zijn tegelijk de opdracht én de lesstof: je kunt ze niet halen
// zonder te begrijpen waar ze over gaan.

import { Key, parseChord, analyzeChord, baseNumeral, keyLabel, diatonicChords, noteName } from "./theory";
import { SongData, sectionKey } from "./song";
import { Dict } from "@/i18n/dict";

export type SectionKey = "verse" | "chorus";

export type Constraint =
  | { kind: "key"; key: Key }
  | { kind: "sections"; required: SectionKey[] }
  | { kind: "minBars"; count: number }
  | { kind: "degrees"; required: string[] }
  | { kind: "progression"; sequence: string[] }
  | { kind: "endsOn"; numeral: string; section?: SectionKey }
  | { kind: "diatonicOnly" }
  | { kind: "triadLine"; minBars: number }
  | { kind: "inversions"; min: number }
  | { kind: "stringSets"; min: number }
  | { kind: "modulation"; to: Key };

export interface CheckResult {
  label: string;
  satisfied: boolean;
  detail: string;
}

interface AnalyzedBar {
  numeral: string;
  base: string;
  diatonic: boolean;
  symbol: string;
}

function analyze(song: SongData): AnalyzedBar[] {
  const out: AnalyzedBar[] = [];
  for (const section of song.sections) {
    const key = sectionKey(song, section);
    for (const bar of section.bars) {
      const chord = parseChord(bar.chord);
      if (!chord) continue;
      const deg = analyzeChord(chord, key);
      out.push({
        numeral: deg.numeral,
        base: baseNumeral(deg.numeral),
        diatonic: deg.diatonic,
        symbol: bar.chord,
      });
    }
  }
  return out;
}

function containsSequence(bars: AnalyzedBar[], sequence: string[]): boolean {
  const wanted = sequence.map(baseNumeral);
  // Herhalingen van hetzelfde akkoord tellen als één stap, zodat een progressie
  // over acht maten met dubbele maten ook meetelt.
  const collapsed = bars.filter((b, i) => i === 0 || b.base !== bars[i - 1].base);
  for (let i = 0; i + wanted.length <= collapsed.length; i++) {
    if (wanted.every((w, j) => collapsed[i + j].base === w)) return true;
  }
  return false;
}

export function checkConstraint(c: Constraint, song: SongData, t: Dict): CheckResult {
  const bars = analyze(song);

  switch (c.kind) {
    case "key": {
      const match = song.key.tonic === c.key.tonic && song.key.mode === c.key.mode;
      return {
        label: t.cIn(keyLabel(c.key, t)),
        satisfied: match,
        detail: match ? "" : t.cInDetail(keyLabel(song.key, t)),
      };
    }
    case "sections": {
      const have = song.sections.filter((s) => s.bars.some((b) => b.chord.trim()));
      const names = c.required.map((r) => (r === "verse" ? t.verse : t.chorus));
      const missing = names.filter(
        (n) => !have.some((s) => s.name.toLowerCase().includes(n.toLowerCase())),
      );
      return {
        label: t.cContains(names.join(" + ")),
        satisfied: missing.length === 0,
        detail: missing.length ? t.cContainsDetail(missing.join(", ")) : "",
      };
    }
    case "minBars":
      return {
        label: t.cMinBars(c.count),
        satisfied: bars.length >= c.count,
        detail: t.cMinBarsDetail(bars.length, c.count),
      };
    case "degrees": {
      const present = new Set(bars.map((b) => b.base));
      const missing = c.required.filter((r) => !present.has(baseNumeral(r)));
      return {
        label: t.cDegrees(c.required.join(", ")),
        satisfied: missing.length === 0,
        detail: missing.length ? t.cDegreesDetail(missing.join(", ")) : "",
      };
    }
    case "progression": {
      const ok = containsSequence(bars, c.sequence);
      return {
        label: t.cProgression(c.sequence.join("-")),
        satisfied: ok,
        detail: ok ? "" : t.cProgressionDetail,
      };
    }
    case "endsOn": {
      const wanted = c.section ? (c.section === "verse" ? t.verse : t.chorus) : null;
      const section = wanted
        ? song.sections.find((s) => s.name.toLowerCase().includes(wanted.toLowerCase()))
        : song.sections[song.sections.length - 1];
      const filled = section?.bars.filter((b) => b.chord.trim()) ?? [];
      const last = filled[filled.length - 1];
      const chord = last ? parseChord(last.chord) : null;
      const deg = chord && section ? analyzeChord(chord, sectionKey(song, section)) : null;
      const ok = deg ? baseNumeral(deg.numeral) === baseNumeral(c.numeral) : false;
      return {
        label: t.cEndsOn(wanted ?? t.cLastSection, c.numeral),
        satisfied: ok,
        detail: deg ? t.cEndsOnDetail(deg.numeral) : t.cEndsOnEmpty,
      };
    }
    case "diatonicOnly": {
      const strays = bars.filter((b) => !b.diatonic);
      return {
        label: t.cDiatonic,
        satisfied: bars.length > 0 && strays.length === 0,
        detail: strays.length
          ? t.cDiatonicDetail([...new Set(strays.map((s) => s.symbol))].join(", "))
          : "",
      };
    }
    case "triadLine": {
      const count = song.sections.flatMap((s) => s.bars).filter((b) => b.triad && b.chord.trim()).length;
      return {
        label: t.cTriadLine(c.minBars),
        satisfied: count >= c.minBars,
        detail: t.cTriadLineDetail(count, c.minBars),
      };
    }
    case "inversions": {
      const used = new Set(
        song.sections.flatMap((s) => s.bars).filter((b) => b.triad).map((b) => b.triad!.inversion),
      );
      return {
        label: t.cInversions(c.min),
        satisfied: used.size >= c.min,
        detail: t.cInversionsDetail(used.size),
      };
    }
    case "stringSets": {
      const used = new Set(
        song.sections.flatMap((s) => s.bars).filter((b) => b.triad).map((b) => b.triad!.stringSet),
      );
      return {
        label: t.cStringSets(c.min),
        satisfied: used.size >= c.min,
        detail: t.cStringSetsDetail(used.size),
      };
    }
    case "modulation": {
      const other = song.sections.filter(
        (s) => s.key && (s.key.tonic !== song.key.tonic || s.key.mode !== song.key.mode),
      );
      const hit = other.some(
        (s) => s.key!.tonic === c.to.tonic && s.key!.mode === c.to.mode,
      );
      return {
        label: t.cModulation(keyLabel(c.to, t)),
        satisfied: hit,
        detail: hit ? "" : t.cModulationDetail,
      };
    }
  }
}

export function checkAll(constraints: Constraint[], song: SongData, t: Dict): CheckResult[] {
  return constraints.map((c) => checkConstraint(c, song, t));
}

/** Hint-tekst: welke akkoorden hóren bij deze toonsoort. */
export function keyPalette(key: Key): { numeral: string; symbol: string }[] {
  return diatonicChords(key).map((d) => ({
    numeral: d.numeral,
    symbol: symbolFor(d.root, d.quality, key),
  }));
}

function symbolFor(root: number, quality: string, key: Key): string {
  const name = noteName(root, key);
  if (quality === "min") return name + "m";
  if (quality === "dim") return name + "dim";
  return name;
}
