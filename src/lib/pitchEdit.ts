// Toonhoogte per noot (stap 2 van docs/pitchcorrect.md), zoals Melodyne en Flex Pitch: uit de gemeten toon per stap
// (engine_take_pitch, engine/src/pitchedit.rs) noten afleiden, per noot verschuiven, op de toon zetten en rechttrekken, en
// daaruit de verhouding per stap maken die de motor gebruikt (EditOp pitchCurve). Geen React: scripts/verify-pitchedit.ts.

export interface PitchTrack {
  /** Seconden per stap. */
  hop: number;
  /** Hz per stap; 0 is geen toon. */
  hz: number[];
}
export interface PitchNote {
  /** Eerste stap en de stap na de laatste. */
  i0: number;
  i1: number;
  /** Het midden van de noot (MIDI, met breuk): de mediaan. */
  center: number;
}
export interface NoteEdit {
  /** Halve tonen erbij (met breuk). */
  shift: number;
  /** 0 tot 1: hoeveel drift en vibrato naar het midden gaan. */
  flatten: number;
}

export const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / 440);
/** Zo ver van het midden (halve tonen), zo lang (stappen): dan begint een nieuwe noot. */
export const SPLIT_ST = 0.75;
export const SPLIT_STEPS = 4;
/** Een gat zonder toon van hoogstens zoveel stappen breekt een noot niet. */
export const GAP = 2;
export const MIN_STEPS = 3;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** De noten van een meting. */
export function notesOf(t: PitchTrack): PitchNote[] {
  const m = t.hz.map((h) => (h > 0 ? midiOf(h) : NaN));
  const out: PitchNote[] = [];
  let cur: { i0: number; vals: number[]; last: number } | null = null;
  let off: number[] = [];
  let gap = 0;
  const close = (i1: number) => {
    if (cur && i1 - cur.i0 >= MIN_STEPS && cur.vals.length) out.push({ i0: cur.i0, i1, center: median(cur.vals) });
    cur = null;
    off = [];
  };
  for (let i = 0; i < m.length; i++) {
    const v = m[i];
    if (Number.isNaN(v)) {
      gap++;
      if (cur && gap > GAP) close(cur.last + 1);
      continue;
    }
    gap = 0;
    if (!cur) {
      cur = { i0: i, vals: [v], last: i };
      continue;
    }
    const c = median(cur.vals);
    if (Math.abs(v - c) > SPLIT_ST) {
      off.push(i);
      if (off.length >= SPLIT_STEPS) {
        // Een nieuwe noot vanaf de eerste afwijkende stap.
        const start = off[0];
        const vals = off.map((k) => m[k]);
        close(start);
        cur = { i0: start, vals, last: i };
      }
    } else {
      for (const k of off) cur.vals.push(m[k]);
      off = [];
      cur.vals.push(v);
      cur.last = i;
    }
  }
  if (cur) close((cur as { last: number }).last + 1);
  return out;
}

/** Waar een noot heen moet om precies op de dichtstbijzijnde toon te staan. */
export const snapShift = (n: PitchNote) => Math.round(n.center) - n.center;

/** De toon (MIDI) die na de bewerking klinkt op stap `i` van noot `n`, of null zonder toon. */
export function editedAt(t: PitchTrack, n: PitchNote, e: NoteEdit | undefined, i: number): number | null {
  const h = t.hz[i];
  if (!(h > 0)) return null;
  const v = midiOf(h);
  if (!e) return v;
  return n.center + e.shift + (v - n.center) * (1 - Math.min(1, Math.max(0, e.flatten)));
}

/** De verhouding per stap voor de motor (1 is niets), met een korte overgang aan de randen van de noten. */
export function ratiosFor(t: PitchTrack, notes: readonly PitchNote[], edits: Readonly<Record<number, NoteEdit>>): number[] {
  const raw = new Array(t.hz.length).fill(1);
  notes.forEach((n, k) => {
    const e = edits[k];
    if (!e || (!e.shift && !e.flatten)) return;
    for (let i = n.i0; i < n.i1; i++) {
      const to = editedAt(t, n, e, i);
      raw[i] = to === null ? Math.pow(2, e.shift / 12) : Math.pow(2, (to - midiOf(t.hz[i])) / 12);
    }
  });
  // Zacht maken over vijf stappen (40 ms), alleen waar iets verandert.
  if (raw.every((r) => r === 1)) return raw;
  return raw.map((_, i) => {
    let s = 0;
    let c = 0;
    for (let j = i - 2; j <= i + 2; j++) {
      if (j < 0 || j >= raw.length) continue;
      s += raw[j];
      c++;
    }
    return s / c;
  });
}

/** Het antwoord van engine_take_pitch lezen: eerst de stap (f32), dan Hz per stap. */
export function readPitch(buf: ArrayBuffer): PitchTrack {
  const f = new Float32Array(buf);
  return { hop: f[0], hz: Array.from(f.subarray(1)) };
}
