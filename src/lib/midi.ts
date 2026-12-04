import type { TimeMap } from "./tempoMap";
// MIDI-sporen: blokken met noten op de tijdlijn, gespeeld door een instrument in
// de motor (het eigen instrument of een plug-in). Het rekenwerk staat hier, los
// van het scherm, en wordt nagerekend in scripts/verify-theory.ts.

/** Tellen per maat (de studio rekent in 4/4: een maat is 240 / bpm seconden). */
export const BEATS_PER_BAR = 4;

export interface Note {
  id: string;
  /** MIDI-toonhoogte, 60 is de middelste C. */
  pitch: number;
  /** In tellen vanaf het begin van de inhoud van het blok. */
  start: number;
  /** In tellen. */
  length: number;
  /** Aanslag, 1 tot 127. */
  vel: number;
  /** Gedempt: blijft staan, klinkt niet (piano roll, toets M). */
  mute?: boolean;
  /** Release velocity (loslaten), 1 tot 127; zonder: 64. Gaat naar plug-ins (midiCc.ts). */
  rel?: number;
  /** MPE (stap 7 van docs/pianoroll.md): expressie van alleen deze noot (mpe.ts). */
  expr?: NoteExpr;
  /** Articulatie (expression map van het spoor, articulation.ts): de id; zonder: de eerste van de map. */
  art?: string;
  /** Notatie: de letter die de noot krijgt (0 C tot 6 B, F# als Gb is 4); alleen weergave (notation/spell.ts). */
  spell?: number;
  /** Tab: zelf gekozen snaar (1 is de hoogste) en fret vanaf de capo; telt alleen zolang hij de toonhoogte geeft (notation/tab.ts). */
  tab?: { s: number; f: number };
  /** Notatie: zelf gekozen stem (1 steeltjes omhoog, 2 omlaag); zonder rekent de editor hem uit (notation/score.ts). */
  voice?: number;
  /** Notatie: lettergreep onder de noot; eindigt op "-" als het woord doorloopt (notation/lyrics.ts). */
  lyric?: string;
  /** Notatie: couplet 2 en verder onder elkaar (null: geen lettergreep in dat couplet). */
  verses?: (string | null)[];
  /** Notatie: het voorteken altijd tonen, tussen haakjes of verbergen; zonder zoals de regels het zetten (spell.ts). */
  accShow?: "show" | "paren" | "hide";
  /** Notatie: als schuine streep op de middelste lijn (ritme zonder toonhoogte, notation/score.ts). */
  slash?: boolean;
}

/** Een punt van een expressielijn: `at` in tellen vanaf het begin van de noot. */
export interface ExprPt {
  at: number;
  v: number;
}
/** Per noot: toonhoogte in halve tonen (-48 tot 48), druk en timbre (0 tot 127). Rechte lijnen tussen de punten. */
export interface NoteExpr {
  bend?: ExprPt[];
  press?: ExprPt[];
  timbre?: ExprPt[];
}

/** Een blok op de tijdlijn van een MIDI-spoor. */
export interface MidiClip {
  id: string;
  /** Begin op de tijdlijn, in maten. */
  start: number;
  /** Lengte op de tijdlijn, in maten. */
  bars: number;
  /** Waar in de inhoud het blok begint, in maten (na knippen of links bijsnijden), zoals bij drumblokken. */
  offset?: number;
  notes: Note[];
  /** Controllers (CC, pitch bend, aftertouch, program change) als punten per baan, in tellen zoals noten (midiCc.ts). */
  cc?: import("./midiCc").CcLanes;
  /** Opgenomen in een lus met de stand Takes: de noten van elke ronde (midiRecord.ts, `pickLap`). */
  laps?: Note[][];
  /** Welke ronde klinkt (index in `laps`), of -1: alle samen. */
  lap?: number;
  /** De controllers van elke ronde, naast `laps` (opgenomen CC's, pitch bend, aftertouch). */
  lapCc?: (import("./midiCc").CcLanes | undefined)[];
  /** Clip alias: blokken met dezelfde koppeling delen hun inhoud (clipAlias.ts, `syncAliases`). */
  link?: string;
  /** Alleen tijdens een bewerking: een net gemaakte alias (`makeAlias`), weg na `syncAliases`. */
  fresh?: boolean;
  /**
   * Alleen op wat `playedClips` (midiFx.ts) teruggeeft, nooit bewaard: zoveel tellen na het eind klinkt nog wat de
   * MIDI-effecten maakten (de echostaart). `audibleNotes` laat het venster zo lang doorlopen.
   */
  tail?: number;
}

/** De presets van het eigen instrument. */
export const SYNTH_PRESETS = ["keys", "bass", "pluck", "pad", "lead"] as const;
export type SynthPreset = (typeof SYNTH_PRESETS)[number];
export const PRESET_NAMES: Record<SynthPreset, string> = { keys: "Keys", bass: "Bass", pluck: "Pluck", pad: "Pad", lead: "Lead" };

/**
 * Wat een spoor laat klinken: het eigen instrument (een preset), de eigen drumkit ("drums": de klanken
 * uit drumSynth.ts, met de pads en patronen in `TrackSpec.drums`), of een instrument-plug-in.
 */
export type Instrument =
  | { type: "synth"; preset: SynthPreset }
  | { type: "drums" }
  | { type: "plugin"; plugin: { format: "clap" | "vst3" | "au"; path: string; id: string; name: string; vendor?: string }; state?: string; ab?: import("./abCompare").AbStore }
  /** Hardware buiten de computer (vanaf app 0.70.0): de noten gaan naar een MIDI-uitgang, kanaal 0..15. */
  | { type: "external"; port: string; channel: number }
  /** De sampler (docs/sampler.md): een take als instrument, alleen in de motor. */
  | import("./sampler").SamplerInstrument;

export const DEFAULT_INSTRUMENT: Instrument = { type: "synth", preset: "keys" };
export const DRUM_KIT: Instrument = { type: "drums" };

/** Of een spoor MIDI-blokken met inhoud heeft (of een leeg blok: ook dan is het een instrumentspoor). */
export const hasMidi = (d: { midiClips?: Record<string, MidiClip[]> }, trackId: string) => (d.midiClips?.[trackId]?.length ?? 0) > 0;
/** Of een spoor patroonblokken heeft (met een kit om ze uit te lezen). */
export const hasPatterns = (tr: { id: string; drums?: unknown }, d: { drumClips?: Record<string, unknown[]> }) => !!tr.drums && (d.drumClips?.[tr.id]?.length ?? 0) > 0;

type InstTrack = { kind?: string; instrument?: Instrument; id: string; drums?: unknown };
type InstSong = { midiClips?: Record<string, MidiClip[]>; drumClips?: Record<string, unknown[]> };

/**
 * Wat de blokken van een spoor speelt, of null voor een gewoon audiospoor. Een gekozen instrument maakt
 * een spoor een instrumentspoor; zonder keuze spelen patroonblokken de eigen drumkit en MIDI-blokken
 * het eigen instrument. Een drumspoor van voor 0.55.0 (`kind: "drums"`) is de drumkit.
 */
export function instrumentOf(tr: InstTrack, d: InstSong): Instrument | null {
  if (tr.kind === "group") return null;
  if (tr.kind === "drums") return DRUM_KIT;
  return tr.instrument ?? (hasPatterns(tr, d) ? DRUM_KIT : hasMidi(d, tr.id) ? DEFAULT_INSTRUMENT : null);
}

/** Of de eigen drumkit dit spoor speelt (dan rekent de export van de browser de drums uit, als stem). */
export const playsKit = (tr: InstTrack, d: InstSong) => instrumentOf(tr, d)?.type === "drums";

/** Of het instrument van dit spoor in de motor klinkt (het eigen instrument of een plug-in), niet de kit. */
export const engineInstrument = (tr: InstTrack, d: InstSong): Exclude<Instrument, { type: "drums" }> | null => {
  const i = instrumentOf(tr, d);
  return i && i.type !== "drums" ? i : null;
};

/** Sporen van app 0.39.0 met `kind: "midi"` worden een gewoon spoor met een instrument. */
export function adoptMidiKind(d: { tracks?: { kind?: string; instrument?: Instrument }[] }): boolean {
  let changed = false;
  for (const t of d.tracks ?? []) {
    if (t.kind !== "midi") continue;
    delete t.kind;
    t.instrument ??= { ...DEFAULT_INSTRUMENT };
    changed = true;
  }
  return changed;
}

/**
 * Drumsporen van voor 0.55.0 (`kind: "drums"`) worden een gewoon spoor met de drumkit als instrument.
 * Pads, patronen en blokken blijven zoals ze waren, dus het klinkt precies hetzelfde. Zo'n spoor had
 * nooit regions: een lege lijst voorkomt dat oude takes zonder spoor erop belanden.
 */
export function adoptDrumKind(d: { tracks?: { id: string; kind?: string; instrument?: Instrument }[]; regions?: Record<string, unknown[]> }): boolean {
  let changed = false;
  for (const t of d.tracks ?? []) {
    if (t.kind !== "drums") continue;
    delete t.kind;
    t.instrument ??= { ...DRUM_KIT };
    d.regions = { ...(d.regions ?? {}) };
    d.regions[t.id] ??= [];
    changed = true;
  }
  return changed;
}

export const instrumentName = (i: Instrument | undefined) => {
  const x = i ?? DEFAULT_INSTRUMENT;
  return x.type === "synth" ? PRESET_NAMES[x.preset] ?? "Keys" : x.type === "drums" ? "Drums" : x.type === "external" ? `${x.port} ${x.channel + 1}` : x.type === "sampler" ? x.name ?? "Sampler" : x.plugin.name;
};

let seq = 0;
export const noteId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;
export const midiClipId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

/** De inhoud zichtbaar in een blok, in tellen: van `offset` tot `offset + bars` maten. */
export function clipWindow(c: MidiClip, map?: TimeMap): [number, number] {
  const o = (c.offset ?? 0) * BEATS_PER_BAR;
  // Met een maatsoort die geen 4/4 is past er een ander aantal tellen in het blok.
  return [o, o + (map ? map.quartersBetween(c.start, c.start + c.bars) : c.bars * BEATS_PER_BAR)];
}

/**
 * Uitrekken (zoals een region met Cmd op de rand): de inhoud in het venster wordt `f` keer zo lang, vanaf het begin van
 * het venster. Noten, hun expressie, controllers en lusrondes rekken mee; plek, lengte en offset zet de aanroeper.
 */
export function stretchClip(c: MidiClip, f: number, map?: TimeMap): MidiClip {
  if (!(f > 0) || Math.abs(f - 1) < 1e-9) return c;
  const a = clipWindow(c, map)[0];
  const at = (t: number) => (t < a ? t : a + (t - a) * f);
  const ex = (pts?: ExprPt[]) => pts?.map((p) => ({ ...p, at: p.at * f }));
  const note = (n: Note): Note => {
    const out = { ...n, start: at(n.start), length: n.start < a ? n.length : n.length * f };
    if (n.expr) out.expr = Object.fromEntries(Object.entries(n.expr).map(([k, v]) => [k, ex(v)])) as NoteExpr;
    return out;
  };
  const out: MidiClip = { ...c, notes: c.notes.map(note) };
  if (c.laps) out.laps = c.laps.map((l) => l.map(note));
  const lanes = (cc: MidiClip["cc"]) => (cc ? (Object.fromEntries(Object.entries(cc).map(([k, pts]) => [k, pts?.map((p) => ({ ...p, at: at(p.at) }))])) as MidiClip["cc"]) : cc);
  if (c.lapCc) out.lapCc = c.lapCc.map(lanes);
  if (c.cc) out.cc = Object.fromEntries(Object.entries(c.cc).map(([k, pts]) => [k, pts?.map((p) => ({ ...p, at: at(p.at) }))])) as MidiClip["cc"];
  return out;
}

/** De noten die in een blok klinken, ingekort tot het venster, in tellen vanaf het begin van het blok. */
export function audibleNotes(c: MidiClip, map?: TimeMap): { pitch: number; start: number; length: number; vel: number; id: string; rel?: number; expr?: NoteExpr; art?: string }[] {
  const [a, end] = clipWindow(c, map);
  const b = end + (c.tail ?? 0);
  const out = [];
  for (const n of c.notes) {
    const s = Math.max(n.start, a);
    const e = Math.min(n.start + n.length, b);
    // Een noot die voor het venster begon klinkt niet (zoals in elke DAW): alleen noten die erin beginnen.
    if (n.mute || n.start < a - 1e-9 || e - s <= 1e-9) continue;
    out.push({ id: n.id, pitch: n.pitch, vel: n.vel, start: s - a, length: e - s, ...(n.rel ? { rel: n.rel } : {}), ...(n.expr ? { expr: n.expr } : {}), ...(n.art ? { art: n.art } : {}) });
  }
  return out.sort((x, y) => x.start - y.start || x.pitch - y.pitch);
}

/** Alle noten van een spoor in seconden op de tijdbalk, voor de motor. */
export function notesInSeconds(clips: MidiClip[] | undefined, map: TimeMap, keepArt = false): { start: number; length: number; pitch: number; vel: number; rel?: number; art?: string }[] {
  const out: { start: number; length: number; pitch: number; vel: number; rel?: number; art?: string }[] = [];
  for (const c of clips ?? []) {
    const at = map.sec(c.start);
    const beat = map.barSeconds(0) / BEATS_PER_BAR;
    for (const n of audibleNotes(c, map)) {
      // Zonder wisselingen precies zoals vroeger; anders via de kwartnoten van de kaart.
      const rel = { ...(n.rel ? { rel: n.rel } : {}), ...(keepArt && n.art ? { art: n.art } : {}) };
      if (map.constant) out.push({ start: at + n.start * beat, length: n.length * beat, pitch: n.pitch, vel: n.vel, ...rel });
      else out.push({ start: at + map.secOfQuarters(c.start, 0, n.start), length: map.secOfQuarters(c.start, n.start, n.start + n.length), pitch: n.pitch, vel: n.vel, ...rel });
    }
  }
  return out.sort((x, y) => x.start - y.start || x.pitch - y.pitch);
}

/** Een blok knippen op maat `at` (binnen het blok): beide helften houden hun noten, elk ziet zijn deel. */
export function splitMidiClip(c: MidiClip, at: number, map: TimeMap, newId = midiClipId()): [MidiClip, MidiClip] | null {
  if (at <= c.start + 1e-9 || at >= c.start + c.bars - 1e-9) return null;
  const left = at - c.start;
  // De inhoud schuift in tellen: in een andere maatsoort dan 4/4 is dat niet vier per maat.
  const shift = map.changes ? map.quartersBetween(c.start, at) / BEATS_PER_BAR : left;
  return [
    { ...c, bars: left },
    { ...c, id: newId, start: at, bars: c.bars - left, offset: (c.offset ?? 0) + shift, notes: c.notes.map((n) => ({ ...n })) },
  ];
}

/** Op het raster zetten: begin naar het dichtstbijzijnde stapje, lengte minstens één stapje. */
export function quantize(notes: Note[], step: number, ids?: ReadonlySet<string>): Note[] {
  if (!(step > 0)) return notes;
  return notes.map((n) => {
    if (ids && !ids.has(n.id)) return n;
    const s = Math.round(n.start / step) * step;
    const e = Math.max(s + step, Math.round((n.start + n.length) / step) * step);
    return { ...n, start: Math.max(0, s), length: e - Math.max(0, s) };
  });
}

/** Een blok dat net groot genoeg is voor zijn noten, op hele maten (minstens één). */
export function barsFor(notes: Note[], offset = 0): number {
  const end = notes.reduce((m, n) => Math.max(m, n.start + n.length), 0) - offset * BEATS_PER_BAR;
  return Math.max(1, Math.ceil(end / BEATS_PER_BAR - 1e-9));
}

/** Naam van een toonhoogte (C4 is 60, zoals in de meeste DAW's). */
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const pitchName = (p: number) => `${NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
export const isBlackKey = (p: number) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);

/** Een opgenomen noot in maten op de tijdbalk (uit de motor, zie engine/src/midiin.rs). */
export interface RecordedNote {
  start: number;
  length: number;
  pitch: number;
  vel: number;
  /** Expressie per noot (MPE), `at` in tellen vanaf het begin van de opgenomen noot. */
  expr?: NoteExpr;
}

/** Zo ver voor het opnamebegin mag een noot vallen en toch meetellen (een achtste tel, een vroege aanslag). */
const EARLY = 1 / 32;

/**
 * Opgenomen noten als één blok. Zonder lus: van het opnamebegin `from` tot de hele maat na de laatste
 * noot. In een lus (`to`): precies de lus, en alle rondes samen in dat ene blok (zoals een drummer een
 * patroon ronde voor ronde opbouwt). Wat ver voor het begin of na het eind ligt valt weg; een noot die
 * over het eind loopt wordt ingekort. Null als er niets overblijft.
 */
export function recordedClip(notes: RecordedNote[], from: number, to: number | null = null, id = midiClipId()): MidiClip | null {
  const inside = notes.filter((n) => n.start >= from - EARLY && (to === null || n.start < to - 1e-9) && n.length > 0);
  if (!inside.length) return null;
  const last = Math.max(...inside.map((n) => n.start + n.length));
  const end = to ?? Math.max(Math.floor(from) + 1, Math.ceil(last - 1e-9));
  const out: Note[] = inside.map((n) => {
    const s = Math.max(n.start, from);
    const e = Math.min(n.start + n.length, end);
    const note: Note = {
      id: noteId(),
      pitch: Math.max(0, Math.min(127, Math.round(n.pitch))),
      start: (s - from) * BEATS_PER_BAR,
      length: Math.max(1 / 64, (e - s) * BEATS_PER_BAR),
      vel: Math.max(1, Math.min(127, Math.round(n.vel))),
    };
    if (n.expr) {
      // Begon de noot voor het blok, dan schuift zijn lijn mee; wat buiten de noot valt gaat weg.
      const cut = (s - n.start) * BEATS_PER_BAR;
      const expr: NoteExpr = {};
      for (const [k, pts] of Object.entries(n.expr) as [keyof NoteExpr, ExprPt[] | undefined][]) {
        const moved = (pts ?? []).map((p) => ({ at: p.at - cut, v: p.v })).filter((p) => p.at <= note.length + 1e-9);
        // Wat voor het begin lag: alleen de laatste waarde blijft, op het begin.
        const before = moved.filter((p) => p.at < 0);
        const kept = [...(before.length ? [{ at: 0, v: before[before.length - 1].v }] : []), ...moved.filter((p) => p.at >= 0)];
        if (kept.length) expr[k] = kept;
      }
      if (Object.keys(expr).length) note.expr = expr;
    }
    return note;
  });
  out.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { id, start: from, bars: end - from, notes: out };
}
