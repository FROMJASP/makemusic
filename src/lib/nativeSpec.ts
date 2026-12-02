// Wat de eigen motor van de app moet spelen, uit een project. Los van het
// scherm en van de motor, zodat het na te rekenen is (scripts/verify-native.ts):
// elk geluid dat de browser laat horen moet hier een plek krijgen.
//
// - Een audiospoor zonder effecten: zijn regions, die de motor zelf afspeelt
//   (fades en volume live, zonder iets uit te rekenen).
// - Een drumspoor, een audiospoor met effecten en de akkoordbegeleiding: als
//   "stem", vooraf uitgerekend met dezelfde code als de export, vóór fader en
//   pan. De motor speelt die af als één region.
// - De klik rekent de motor zelf.
// - Automation: volume en pan (ook van de master) speelt de motor zelf per
//   monster (`volumeAuto`, `panAuto`, `masterAuto`, in seconden). De lijnen van
//   effecten zitten in de stem (renderStem), net als de effecten zelf.
// Nog niet: effecten op de master (en dus ook hun automation).

import type { Take } from "@/db/schema";
import type { ArrangementSpec } from "@/lib/engine";
import { rateOf, regionsOf } from "@/lib/regions";
import { tracksOf, type SongData, type TrackSpec } from "@/lib/song";
import { fxLanes, inSeconds, PAN, VOLUME, type Automation } from "@/lib/automation";

/** Een vooraf uitgerekend spoor zoals de motor het kent. */
export interface Stem {
  sampleId: string;
  /** Waar het geluid begint, in seconden (stilte ervoor is weggelaten). */
  start: number;
  length: number;
}

/**
 * Hoe de motor een soort spoor speelt. Komt er een soort bij in song.ts, dan
 * weigert de compiler tot hier staat hoe die klinkt: zo kan er geen spoor
 * stilletjes ontbreken in de motor.
 */
function playedAs(kind: NonNullable<TrackSpec["kind"]>): "regions" | "stem" | "bus" {
  switch (kind) {
    case "audio":
      return "regions";
    case "drums":
      return "stem";
    case "group":
      // Een bus in de motor; met effecten als stem van al zijn leden (zie isStemGroup).
      return "bus";
    default: {
      const nieuw: never = kind;
      throw new Error(`geen motorweg voor spoorsoort ${String(nieuw)}`);
    }
  }
}

/** Of de browser dit spoor in stereo bij zijn pan aflevert, ook als links en rechts gelijk zijn. */
export const stemIsStereo = (song: SongData, id: string) => {
  const k = tracksOf(song).find((t) => t.id === id)?.kind;
  return k === "drums" || k === "group";
};

/** De groep van een spoor, als die bestaat (een groep zit nooit in een groep). */
export function groupOf(song: SongData, tr: TrackSpec): TrackSpec | null {
  if (!tr.group || tr.kind === "group") return null;
  return tracksOf(song).find((t) => t.id === tr.group && t.kind === "group") ?? null;
}

/** Een groep met effecten rekent de motor vooraf uit: alle leden door de inserts van de groep. */
export const isStemGroup = (tr: TrackSpec) => tr.kind === "group" && (tr.inserts?.length ?? 0) > 0;

/** Of een spoor in zo'n groep zit: dan klinkt het via de stem van de groep, niet los. */
export const inStemGroup = (song: SongData, tr: TrackSpec) => {
  const g = groupOf(song, tr);
  return !!g && isStemGroup(g);
};

/** Of een spoor als stem moet: alles wat de motor niet zelf uit regions kan spelen. */
export const needsStem = (tr: TrackSpec) => {
  const how = playedAs(tr.kind ?? "audio");
  if (how === "bus") return isStemGroup(tr);
  return how === "stem" || (tr.inserts?.length ?? 0) > 0;
};

/** De leden die in de stem van een groep meeklinken: wat te horen is en niet opgenomen wordt. */
export function stemMembers(song: SongData, groupId: string, audible: (id: string) => boolean, skip: ReadonlySet<string> = new Set()): string[] {
  return tracksOf(song)
    .filter((t) => t.group === groupId && t.kind !== "group" && !skip.has(t.id) && audible(t.id))
    .map((t) => t.id);
}

/** Een vingerafdruk van alles wat het geluid van een stem bepaalt. */
export function stemKey(song: SongData, takes: Take[], id: string, members: string[] = []): string {
  const bpm = song.bpm ?? 92;
  if (id === "__chords") return hash(JSON.stringify(["chords", bpm, song.sections.map((s) => s.bars.map((b) => b.chord))]));
  const tracks = tracksOf(song);
  const tr = tracks.find((t) => t.id === id);
  if (!tr) return hash(id);
  if (tr.kind === "group") {
    // Wat de groep laat horen: elk lid zoals het klinkt, met zijn fader, pan en fase.
    const parts = members.map((m) => {
      const mt = tracks.find((t) => t.id === m);
      return [stemKey(song, takes, m), mt?.volumeDb ?? 0, mt?.pan ?? 0, !!mt?.phase, mt?.automation ?? null];
    });
    return hash(JSON.stringify(["group", bpm, !!song.tape, tr.inserts ?? [], fxLanes(tr.automation), parts]));
  }
  const sound =
    tr.kind === "drums"
      ? [tr.drums, song.drumClips?.[tr.id] ?? []]
      : [regionsOf(song, takes, tr.id, tracks[0].id), takes.filter((t) => t.trackId === tr.id || !t.trackId).map((t) => t.id)];
  return hash(JSON.stringify(["track", bpm, !!song.tape, tr.kind ?? "audio", tr.inserts ?? [], fxLanes(tr.automation), sound, song.sections.map((s) => s.bars.length)]));
}

function hash(s: string): string {
  // FNV-1a, twee keer met een ander begin: genoeg om wijzigingen te zien.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0;
  }
  return `stem-${a.toString(16)}${b.toString(16)}`;
}

export interface SpecInput {
  song: SongData;
  takes: Take[];
  audible: (id: string) => boolean;
  /** Sporen die nu niet meespelen (de sporen waarop je opneemt). */
  skip?: ReadonlySet<string>;
  /** De uitgerekende stems, per id (een spoor-id of `__chords`). */
  stems: Record<string, Stem | null>;
}

/** Welke stems er voor dit project nodig zijn. */
export function stemsNeeded(song: SongData, skip: ReadonlySet<string> = new Set()): string[] {
  // De akkoorden zijn een liniaal, geen geluid (Jasper, 30-11-2026): geen begeleidingsstem meer.
  return tracksOf(song).filter((t) => needsStem(t) && !skip.has(t.id) && !inStemGroup(song, t)).map((t) => t.id);
}

export function buildSpec({ song, takes, audible, skip = new Set(), stems }: SpecInput): ArrangementSpec {
  const barDur = 240 / (song.bpm ?? 92);
  const tracks = tracksOf(song);
  // Tape-stand: de motor resamplet zelf, met dezelfde sinc als de webkant.
  const speed = rateOf(song, takes);
  // Volume en pan als lijnen in seconden; alleen als er punten zijn (een oudere motor kent de velden niet).
  const auto = (lanes: Automation | undefined) => {
    const volumeAuto = inSeconds(lanes?.[VOLUME], barDur);
    const panAuto = inSeconds(lanes?.[PAN], barDur);
    return { ...(volumeAuto ? { volumeAuto } : {}), ...(panAuto ? { panAuto } : {}) };
  };
  const stemTrack = (id: string, volumeDb: number, pan: number, invert = false, lanes?: Automation) => {
    const st = stems[id];
    return {
      id,
      volumeDb,
      pan,
      audible: audible(id),
      invert,
      ...auto(lanes),
      regions: st ? [{ takeId: st.sampleId, start: st.start, offset: 0, length: st.length, fadeIn: 0, fadeOut: 0, gainDb: 0, raw: true }] : [],
    };
  };
  return {
    tracks: [
      ...tracks
        .filter((tr) => !skip.has(tr.id) && !inStemGroup(song, tr))
        .map((tr) =>
          needsStem(tr)
            ? { ...stemTrack(tr.id, tr.volumeDb ?? 0, tr.pan ?? 0, !!tr.phase, tr.automation), bus: groupOf(song, tr)?.id }
            : tr.kind === "group"
              ? { id: tr.id, volumeDb: tr.volumeDb ?? 0, pan: tr.pan ?? 0, audible: audible(tr.id), invert: !!tr.phase, ...auto(tr.automation), isBus: true, regions: [] }
              : {
                id: tr.id,
                volumeDb: tr.volumeDb ?? 0,
                pan: tr.pan ?? 0,
                audible: audible(tr.id),
                invert: !!tr.phase,
                ...auto(tr.automation),
                bus: groupOf(song, tr)?.id,
                regions: regionsOf(song, takes, tr.id, tracks[0].id).map((r) => ({
                  takeId: r.takeId,
                  start: r.start * barDur,
                  offset: r.offset,
                  length: r.length,
                  fadeIn: r.fadeIn,
                  fadeOut: r.fadeOut,
                  gainDb: r.gainDb ?? 0,
                  // Alleen als hij afwijkt: een motor van voor de tape-stand kent het veld niet.
                  ...(Math.abs(speed(r) - 1) > 1e-9 ? { rate: speed(r) } : {}),
                })),
              },
        ),
    ],
    masterDb: song.mix?.masterDb ?? 0,
    ...(() => {
      const masterAuto = inSeconds(song.mix?.masterAutomation?.[VOLUME], barDur);
      return masterAuto ? { masterAuto } : {};
    })(),
    clickDb: song.mix?.click?.volumeDb ?? 0,
    clickPan: song.mix?.click?.pan ?? 0,
    clickAudible: audible("__click"),
  };
}

/**
 * Een uitgerekend spoor klaarmaken voor de motor: alleen het stuk waar geluid
 * zit, en mono als links en rechts gelijk zijn (dan geldt de pan-wet voor mono,
 * net als in de browser). Null als het helemaal stil is.
 */
export function trimStem(l: Float32Array, r: Float32Array, sampleRate: number, sampleId: string, stereo = false): { stem: Stem; channels: Float32Array[] } | null {
  let first = -1;
  let last = -1;
  // Drums komen in de browser altijd in stereo bij de pan van het spoor (elke klank heeft zijn eigen pan).
  let mono = !stereo;
  for (let i = 0; i < l.length; i++) {
    if (Math.abs(l[i]) > 1e-6 || Math.abs(r[i]) > 1e-6) {
      if (first < 0) first = i;
      last = i;
    }
    if (mono && Math.abs(l[i] - r[i]) > 1e-7) mono = false;
  }
  if (first < 0) return null;
  const channels = mono ? [l.slice(first, last + 1)] : [l.slice(first, last + 1), r.slice(first, last + 1)];
  return { stem: { sampleId, start: first / sampleRate, length: (last - first + 1) / sampleRate }, channels };
}

/** Een stuk van een opname dat een take wordt. */
export interface TakeSegment {
  /** Van tot welk monster van het opnamebestand (voor nul: stilte ervoor). */
  fileFrom: number;
  fileTo: number;
  /** Waar in de take de region begint (de maatgrens). */
  offsetMs: number;
  /** Hoeveel maten de region beslaat (naar boven afgerond, niets valt weg). */
  barCount: number;
  /** De ronde in een lus (vanaf 1), of 0 zonder lus. */
  lap: number;
}

/**
 * Een opname van de motor in takes: monster k van het bestand hoort op monster
 * `startFrame + k` van de tijdbalk. In een lus elke ronde een take, precies op
 * de maatgrenzen. Zonder lus de hele opname in één take, zoals elke DAW: de
 * region toont het bereik vanaf de maatgrens, maar er gaat niets verloren, ook
 * niet als het begin verkeerd ingeschat is.
 */
export function takeSegments(o: { sampleRate: number; barFrames: number; from: number; to: number; looping: boolean; startFrame: number; frames: number }): TakeSegment[] {
  const { sampleRate: sr, barFrames: barF, startFrame: S } = o;
  const A = Math.round(o.from * barF);
  const B = Math.round(o.to * barF);
  const U = S + o.frames;
  const most = o.to - o.from;
  const bars = (frames: number) => Math.max(1, Math.min(most, Math.ceil(frames / barF - 1e-6)));
  const out: TakeSegment[] = [];
  if (o.looping) {
    const L = B - A;
    for (let n = 0; L > 0 && A + n * L < U; n++) {
      const a = A + n * L;
      const b = Math.min(A + (n + 1) * L, U);
      if (b - a > 0.25 * sr) out.push({ fileFrom: Math.round(a - S), fileTo: Math.round(b - S), offsetMs: 0, barCount: bars(b - a), lap: n + 1 });
    }
    return out;
  }
  const end = Math.min(B, U);
  if (end - A > 0.05 * sr) {
    out.push({
      // Begon de opname pas na de maatgrens, dan stilte ervoor.
      fileFrom: Math.min(0, Math.round(A - S)),
      fileTo: o.frames,
      offsetMs: (Math.max(0, A - S) / sr) * 1000,
      barCount: bars(end - A),
      lap: 0,
    });
  }
  return out;
}
