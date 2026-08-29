// Constraints zijn tegelijk de opdracht én de lesstof: je kunt ze niet halen
// zonder te begrijpen waar ze over gaan.

import { Key, parseChord, analyzeChord, baseNumeral, keyLabel, diatonicChords, noteName } from "./theory";
import { SongData, sectionKey } from "./song";

export type Constraint =
  | { kind: "key"; key: Key }
  | { kind: "sections"; required: string[] }
  | { kind: "minBars"; count: number }
  | { kind: "degrees"; required: string[] }
  | { kind: "progression"; sequence: string[] }
  | { kind: "endsOn"; numeral: string; section?: string }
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

export function checkConstraint(c: Constraint, song: SongData): CheckResult {
  const bars = analyze(song);

  switch (c.kind) {
    case "key": {
      const match = song.key.tonic === c.key.tonic && song.key.mode === c.key.mode;
      return {
        label: `Staat in ${keyLabel(c.key)}`,
        satisfied: match,
        detail: match ? "" : `Je song staat nu in ${keyLabel(song.key)}.`,
      };
    }
    case "sections": {
      const have = song.sections.filter((s) => s.bars.some((b) => b.chord.trim()));
      const missing = c.required.filter(
        (r) => !have.some((s) => s.name.toLowerCase().includes(r.toLowerCase())),
      );
      return {
        label: `Bevat ${c.required.join(" + ")}`,
        satisfied: missing.length === 0,
        detail: missing.length ? `Nog leeg: ${missing.join(", ")}.` : "",
      };
    }
    case "minBars":
      return {
        label: `Minstens ${c.count} maten met akkoorden`,
        satisfied: bars.length >= c.count,
        detail: `${bars.length} van ${c.count} ingevuld.`,
      };
    case "degrees": {
      const present = new Set(bars.map((b) => b.base));
      const missing = c.required.filter((r) => !present.has(baseNumeral(r)));
      return {
        label: `Gebruikt ${c.required.join(", ")}`,
        satisfied: missing.length === 0,
        detail: missing.length ? `Nog niet gebruikt: ${missing.join(", ")}.` : "",
      };
    }
    case "progression": {
      const ok = containsSequence(bars, c.sequence);
      return {
        label: `Bevat ${c.sequence.join("–")} achter elkaar`,
        satisfied: ok,
        detail: ok ? "" : "Deze volgorde staat er nog niet in.",
      };
    }
    case "endsOn": {
      const section = c.section
        ? song.sections.find((s) => s.name.toLowerCase().includes(c.section!.toLowerCase()))
        : song.sections[song.sections.length - 1];
      const filled = section?.bars.filter((b) => b.chord.trim()) ?? [];
      const last = filled[filled.length - 1];
      const chord = last ? parseChord(last.chord) : null;
      const deg = chord && section ? analyzeChord(chord, sectionKey(song, section)) : null;
      const ok = deg ? baseNumeral(deg.numeral) === baseNumeral(c.numeral) : false;
      return {
        label: `${c.section ?? "Laatste sectie"} eindigt op ${c.numeral}`,
        satisfied: ok,
        detail: deg ? `Eindigt nu op ${deg.numeral}.` : "Nog geen akkoorden.",
      };
    }
    case "diatonicOnly": {
      const strays = bars.filter((b) => !b.diatonic);
      return {
        label: "Alleen akkoorden uit de toonsoort",
        satisfied: bars.length > 0 && strays.length === 0,
        detail: strays.length
          ? `Buiten de toonsoort: ${[...new Set(strays.map((s) => s.symbol))].join(", ")}.`
          : "",
      };
    }
    case "triadLine": {
      const count = song.sections.flatMap((s) => s.bars).filter((b) => b.triad && b.chord.trim()).length;
      return {
        label: `Tweede partij in triads over minstens ${c.minBars} maten`,
        satisfied: count >= c.minBars,
        detail: `${count} van ${c.minBars} maten hebben een triad-greep.`,
      };
    }
    case "inversions": {
      const used = new Set(
        song.sections.flatMap((s) => s.bars).filter((b) => b.triad).map((b) => b.triad!.inversion),
      );
      return {
        label: `Minstens ${c.min} verschillende omkeringen`,
        satisfied: used.size >= c.min,
        detail: `${used.size} gebruikt.`,
      };
    }
    case "stringSets": {
      const used = new Set(
        song.sections.flatMap((s) => s.bars).filter((b) => b.triad).map((b) => b.triad!.stringSet),
      );
      return {
        label: `Minstens ${c.min} verschillende snarensets`,
        satisfied: used.size >= c.min,
        detail: `${used.size} gebruikt.`,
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
        label: `Moduleert naar ${keyLabel(c.to)}`,
        satisfied: hit,
        detail: hit ? "" : "Geef een sectie een eigen toonsoort om te moduleren.",
      };
    }
  }
}

export function checkAll(constraints: Constraint[], song: SongData): CheckResult[] {
  return constraints.map((c) => checkConstraint(c, song));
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
