// De keuzes van het exportvenster, zonder React en zonder geluid: de vier doelen
// (Mix, Stems, Premaster, Master) met hun eigen laatste instellingen, het bereik,
// de bestandsnaam uit een sjabloon en wat een formaat toelaat. Nagerekend in
// scripts/verify-export.ts (verify:theory). Alles in docs/export.md.

import { sliceGraphemes } from "./emoji";
import type { LoudTarget } from "./loudness";
import type { SongData } from "./song";

export type ExportTarget = "mix" | "stems" | "premaster" | "master";
export const TARGETS: ExportTarget[] = ["mix", "stems", "premaster", "master"];

export type FileFormat = "wav" | "aiff" | "flac" | "mp3";
export const FORMATS: FileFormat[] = ["wav", "aiff", "flac", "mp3"];
export type Bits = 16 | 24 | 32;
export type Kbps = 320 | 256 | 192;
export const RATES = [44100, 48000, 88200, 96000] as const;

export type Normalize = { kind: "off" } | { kind: "peak"; db: number } | { kind: "lufs"; lufs: number; ceiling: number };

/** Wat elk doel apart onthoudt. */
export interface TargetSettings {
  format: FileFormat;
  /** 32 is float (alleen WAV). */
  bits: Bits;
  kbps: Kbps;
  /** 0: die van het project. */
  rate: number;
  mono: boolean;
  /** Dither bij 16 bit (TPDF). */
  dither: boolean;
  /** Alleen Mix. */
  normalize: Normalize;
  /** De klik mee (Mix en Stems). */
  click: boolean;
  /** Stems: per spoor of per groep (groepen plus sporen zonder groep). */
  stemsBy: "tracks" | "groups";
  /** Stems: zonder inserts, fader, pan en sends. */
  dry: boolean;
  /** Stems: de mix erbij. */
  withMix: boolean;
  /** Stems: in een zip in plaats van een map. */
  zip: boolean;
  /** Premaster: de piek op zoveel dBFS. */
  headroom: number;
  /** Premaster: limiters op de master overslaan. */
  bypassLimiter: boolean;
  /** Master: luidheid en true-peak-plafond. */
  loudness: LoudTarget;
  /** Bestandsnaam, met {project} {target} {track} {n} {date} {time} {version}. */
  name: string;
}

/** `custom`: het gebied zoals in het venster gesleept (los van de selectie van het project). */
export type RangeKind = "song" | "sel" | "loop" | "markers" | "custom";
/** Seconden naklank; -1 is automatisch (tot het stil is, hooguit 10 s). */
export type Tail = 0 | 2 | 5 | -1;

export interface ExportSettings {
  target: ExportTarget;
  range: RangeKind;
  /** Van deel tot en met deel (index in `sections`). */
  markers: { from: number; to: number };
  /** Het gesleepte gebied (bij `custom`), in maten. */
  custom: BarRange | null;
  /** Slepen in het venster zet ook de tijdselectie van het project (dan is het bereik `sel`). */
  syncSel: boolean;
  tail: Tail;
  /** Stilte ervoor en erna, seconden. */
  pre: number;
  post: number;
  /** Waarheen: Bounces van de projectmap, een gekozen map, of downloaden. */
  folder: "bounces" | "folder" | "download";
  folderPath: string | null;
  /** Datum en tijd achter de naam. */
  stamp: boolean;
  /** Na afloop tonen in Finder of Verkenner. */
  reveal: boolean;
  /** Telt per export op, voor {version}. */
  version: number;
  per: Record<ExportTarget, TargetSettings>;
}

const BASE: TargetSettings = {
  format: "wav",
  bits: 24,
  kbps: 320,
  rate: 0,
  mono: false,
  dither: true,
  normalize: { kind: "off" },
  click: false,
  stemsBy: "tracks",
  dry: false,
  withMix: false,
  zip: false,
  headroom: -6,
  bypassLimiter: true,
  loudness: { lufs: -14, ceiling: -1 },
  name: "{project}",
};

export function defaultTarget(t: ExportTarget): TargetSettings {
  switch (t) {
    case "mix":
      return { ...BASE };
    case "stems":
      return { ...BASE, name: "{project} - {n} {track}" };
    case "premaster":
      return { ...BASE, bits: 32, name: "{project} - Premaster" };
    case "master":
      return { ...BASE, bits: 16, rate: 44100, name: "{project} - Master" };
  }
}

export function defaultExport(loudness?: LoudTarget | null): ExportSettings {
  const per = Object.fromEntries(TARGETS.map((t) => [t, defaultTarget(t)])) as Record<ExportTarget, TargetSettings>;
  if (loudness) per.master.loudness = { ...loudness };
  return {
    target: loudness ? "master" : "mix",
    range: "song",
    markers: { from: 0, to: 0 },
    custom: null,
    syncSel: true,
    tail: 2,
    pre: 0,
    post: 0,
    folder: "bounces",
    folderPath: null,
    stamp: false,
    reveal: true,
    version: 0,
    per,
  };
}

/** Wat het project eerder bewaarde (ook de vorm van voor 0.66: bits, rate, click, stems, loudness). */
export type SavedExport = Partial<ExportSettings> & {
  bits?: 16 | 24;
  rate?: number;
  click?: boolean;
  stems?: boolean;
  chords?: boolean;
  loudness?: LoudTarget | null;
};

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

function cleanTarget(t: ExportTarget, raw: Partial<TargetSettings> | undefined): TargetSettings {
  const d = defaultTarget(t);
  const r = raw ?? {};
  const n = r.normalize;
  return {
    format: FORMATS.includes(r.format as FileFormat) ? (r.format as FileFormat) : d.format,
    bits: r.bits === 16 || r.bits === 24 || r.bits === 32 ? r.bits : d.bits,
    kbps: r.kbps === 192 || r.kbps === 256 || r.kbps === 320 ? r.kbps : d.kbps,
    rate: r.rate === 0 || RATES.includes(r.rate as (typeof RATES)[number]) ? (r.rate as number) : d.rate,
    mono: typeof r.mono === "boolean" ? r.mono : d.mono,
    dither: typeof r.dither === "boolean" ? r.dither : d.dither,
    normalize:
      n?.kind === "peak" ? { kind: "peak", db: num(n.db, -30, 0, -1) }
      : n?.kind === "lufs" ? { kind: "lufs", lufs: num(n.lufs, -40, -5, -14), ceiling: num(n.ceiling, -12, 0, -1) }
      : { kind: "off" },
    click: typeof r.click === "boolean" ? r.click : d.click,
    stemsBy: r.stemsBy === "groups" ? "groups" : "tracks",
    dry: typeof r.dry === "boolean" ? r.dry : d.dry,
    withMix: typeof r.withMix === "boolean" ? r.withMix : d.withMix,
    zip: typeof r.zip === "boolean" ? r.zip : d.zip,
    headroom: num(r.headroom, -24, 0, d.headroom),
    bypassLimiter: typeof r.bypassLimiter === "boolean" ? r.bypassLimiter : d.bypassLimiter,
    loudness: r.loudness ? { lufs: num(r.loudness.lufs, -40, -5, -14), ceiling: num(r.loudness.ceiling, -12, 0, -1) } : d.loudness,
    name: typeof r.name === "string" && r.name.trim() ? r.name.slice(0, 200) : d.name,
  };
}

/**
 * De instellingen uit het project; zonder eigen keuze die van de workspace (Voice-over:
 * Master op -16 LUFS). De oude vorm wordt omgezet: met een luidheidsdoel Master, met
 * stems Stems (plus de mix), anders Mix.
 */
export function cleanExport(raw: SavedExport | undefined, wsLoudness?: LoudTarget | null): ExportSettings {
  if (!raw || typeof raw !== "object") return defaultExport(wsLoudness);
  const d = defaultExport(wsLoudness);
  if (!raw.per) {
    // De vorm van voor 0.66.
    const per = d.per;
    const bits = raw.bits === 16 ? 16 : 24;
    const rate = raw.rate === 44100 || raw.rate === 48000 ? raw.rate : 0;
    for (const t of TARGETS) {
      if (t === "master" || t === "premaster") continue;
      per[t] = { ...per[t], bits, rate, click: !!raw.click };
    }
    per.stems.withMix = true;
    const loud = raw.loudness !== undefined ? raw.loudness : wsLoudness;
    if (loud) per.master.loudness = { ...loud };
    return { ...d, target: loud ? "master" : raw.stems ? "stems" : "mix", per };
  }
  const per = Object.fromEntries(TARGETS.map((t) => [t, cleanTarget(t, raw.per?.[t])])) as Record<ExportTarget, TargetSettings>;
  return {
    target: TARGETS.includes(raw.target as ExportTarget) ? (raw.target as ExportTarget) : d.target,
    range: raw.range === "sel" || raw.range === "loop" || raw.range === "markers" || raw.range === "custom" ? raw.range : "song",
    markers: { from: Math.max(0, Math.round(num(raw.markers?.from, 0, 999, 0))), to: Math.max(0, Math.round(num(raw.markers?.to, 0, 999, 0))) },
    custom: cleanBars(raw.custom),
    syncSel: raw.syncSel !== false,
    tail: raw.tail === 0 || raw.tail === 5 || raw.tail === -1 ? raw.tail : 2,
    pre: num(raw.pre, 0, 10, 0),
    post: num(raw.post, 0, 10, 0),
    folder: raw.folder === "folder" || raw.folder === "download" ? raw.folder : "bounces",
    folderPath: typeof raw.folderPath === "string" ? raw.folderPath : null,
    stamp: !!raw.stamp,
    reveal: raw.reveal !== false,
    version: Math.max(0, Math.round(num(raw.version, 0, 1e6, 0))),
    per,
  };
}

function cleanBars(x: unknown): BarRange | null {
  const r = x as BarRange | null | undefined;
  if (!r || typeof r.from !== "number" || typeof r.to !== "number" || !Number.isFinite(r.from) || !Number.isFinite(r.to)) return null;
  const from = Math.max(0, Math.min(1e5, r.from));
  const to = Math.max(0, Math.min(1e5, r.to));
  return to > from ? { from, to } : null;
}

/** Wat een formaat toelaat: AIFF en FLAC tot 24 bit, MP3 alleen 32, 44,1 of 48 kHz. */
export function effective(t: TargetSettings, projectRate: number): TargetSettings & { sampleRate: number } {
  let sampleRate = t.rate || projectRate || 48000;
  let bits = t.bits;
  if (t.format !== "wav" && bits === 32) bits = 24;
  if (t.format === "mp3") {
    bits = 16;
    if (sampleRate > 48000) sampleRate = sampleRate % 44100 === 0 ? 44100 : 48000;
  }
  // FLAC kent tot 655 kHz, AIFF en WAV alles: verder niets.
  return { ...t, bits, sampleRate };
}

/** De extensie van een formaat. */
export const EXT: Record<FileFormat, string> = { wav: "wav", aiff: "aif", flac: "flac", mp3: "mp3" };

/** Van maat tot maat (de tweede telt niet mee). */
export interface BarRange {
  from: number;
  to: number;
}

/**
 * Het bereik in maten. Valt een keuze weg (geen selectie, geen lus), dan het hele stuk.
 * Delen: van het begin van `markers.from` tot het eind van `markers.to`.
 */
export function resolveRange(
  s: Pick<ExportSettings, "range" | "markers"> & { custom?: BarRange | null },
  song: Pick<SongData, "sections">,
  end: number,
  sel: BarRange | null,
  loop: BarRange | null,
): BarRange {
  if (s.range === "sel" && sel && sel.to > sel.from) return { from: sel.from, to: sel.to };
  if (s.range === "custom" && s.custom && s.custom.to > s.custom.from) return { from: s.custom.from, to: s.custom.to };
  if (s.range === "loop" && loop && loop.to > loop.from) return { from: loop.from, to: loop.to };
  if (s.range === "markers" && song.sections.length) {
    const n = song.sections.length;
    const a = Math.min(n - 1, Math.max(0, s.markers.from));
    const b = Math.min(n - 1, Math.max(a, s.markers.to));
    let from = 0;
    for (let i = 0; i < a; i++) from += song.sections[i].bars.length;
    let to = from;
    for (let i = a; i <= b; i++) to += song.sections[i].bars.length;
    if (to > from) return { from, to };
  }
  return { from: 0, to: end };
}

/** Een naam die op Windows, macOS en Linux kan (zoals safe_name in de crate ohmydaw-project). */
export function safeName(s: string): string {
  let out = s.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  out = out.replace(/^[. ]+|[. ]+$/g, "");
  // Inkorten per zichtbaar teken: nooit een emoji doormidden (een los half teken mag niet in een bestandsnaam).
  return sliceGraphemes(out, 120).trim() || "OhMyDAW";
}

export interface NameVars {
  project: string;
  target: string;
  track?: string;
  n?: number;
  version: number;
  date: Date;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dateOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d: Date) => `${pad(d.getHours())}${pad(d.getMinutes())}`;

/** Het sjabloon ingevuld, zonder extensie. Met `stamp` komen datum en tijd erachter (als ze er nog niet in staan). */
export function fileName(template: string, v: NameVars, stamp = false): string {
  let t = template;
  if (stamp && !/\{(date|time)\}/.test(t)) t += " {date} {time}";
  const out = t.replace(/\{(\w+)\}/g, (all, k: string) => {
    switch (k) {
      case "project": return v.project;
      case "target": return v.target;
      case "track": return v.track ?? v.target;
      case "n": return v.n == null ? "" : pad(v.n);
      case "date": return dateOf(v.date);
      case "time": return timeOf(v.date);
      case "version": return `v${v.version}`;
      default: return all;
    }
  });
  return safeName(out);
}

export const NAME_TOKENS = ["project", "track", "n", "date", "time", "version"] as const;

/** Het begin en eind van elk deel in maten (de knoppen boven het overzicht, en Markers). */
export function sectionSpans(song: Pick<SongData, "sections">): BarRange[] {
  const out: BarRange[] = [];
  let at = 0;
  for (const s of song.sections) {
    const to = at + s.bars.length;
    out.push({ from: at, to });
    at = to;
  }
  return out;
}

/** Welke snelknop het gebied nu precies is (om hem te laten oplichten), of null. */
export function rangeButton(r: BarRange, song: BarRange, sel: BarRange | null, loop: BarRange | null, sections: BarRange[]): string | null {
  const same = (a: BarRange | null) => !!a && Math.abs(a.from - r.from) < 1e-6 && Math.abs(a.to - r.to) < 1e-6;
  if (same(song)) return "song";
  if (same(sel)) return "sel";
  if (same(loop)) return "loop";
  const i = sections.findIndex((x) => same(x));
  return i >= 0 ? `s${i}` : null;
}

/**
 * Een rand van het gebied verslepen: op het raster (`step` maten; 0 is vrij), nooit voorbij de andere rand
 * (minstens een rasterstap, of 1/64 maat vrij) en nooit voor 0.
 */
export function dragEdge(r: BarRange, edge: "from" | "to" | "move", at: number, step: number, grab = 0): BarRange {
  const snap = (x: number) => (step > 0 ? Math.round(x / step) * step : x);
  const min = step > 0 ? step : 1 / 64;
  if (edge === "move") {
    const len = r.to - r.from;
    const from = Math.max(0, snap(at - grab));
    return { from, to: from + len };
  }
  if (edge === "from") return { from: Math.max(0, Math.min(snap(at), r.to - min)), to: r.to };
  return { from: r.from, to: Math.max(snap(at), r.from + min) };
}

/**
 * Wat het venster laat zien als bestandsnamen: de eerste paar en hoeveel het er samen zijn. Dezelfde volgorde en
 * nummers als runExport (exportJob.ts): bij stems eerst de mix (nummer 00), dan de sporen, de klik als laatste.
 */
export function previewFiles(
  s: ExportSettings,
  v: { project: string; version: number; date: Date; targets: Record<ExportTarget, string>; mix: string; click: string },
  stems: string[],
  zipped: boolean,
  max = 3,
): { names: string[]; total: number; sub: string | null } {
  const t = s.per[s.target];
  const ext = EXT[t.format];
  const vars: NameVars = { project: v.project, target: v.targets[s.target], version: v.version, date: v.date };
  if (s.target !== "stems") return { names: [`${fileName(t.name, vars, s.stamp)}.${ext}`], total: 1, sub: null };
  const sub = fileName("{project} stems", vars, s.stamp);
  if (zipped) return { names: [`${sub}.zip`], total: 1, sub: null };
  const parts = [...(t.withMix ? [{ track: v.mix, n: 0 }] : []), ...stems.map((track, i) => ({ track, n: i + 1 })), ...(t.click ? [{ track: v.click, n: stems.length + 1 }] : [])];
  return { names: parts.slice(0, max).map((x) => `${fileName(t.name, { ...vars, ...x }, s.stamp)}.${ext}`), total: parts.length, sub };
}
