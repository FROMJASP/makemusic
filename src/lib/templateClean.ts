// Projecttemplates (3-12-2026, Jasper: een template is wat er in een project zit, een
// workspace hoe de studio eruitziet). Sporen met hun instellingen, groepen, sends,
// inserts met de toestand van plug-ins, instrumenten, de master, tempo, toonsoort en
// samplerate; nooit takes, regions of geluid. MIDI- en drumblokken alleen als je dat
// aanvinkt. Zonder React of localStorage, zodat de server (/api/prefs, /api/projects)
// dezelfde regels gebruikt als het scherm (src/lib/templates.ts).

import { cleanMeters, cleanTempos, type MeterPoint, type TempoPoint } from "./tempoMap";
import { bars, PROJECT_RATES, type ProjectRate, type Section, type SongData, type TrackSpec } from "./song";
import { keyFromId } from "./keys";
import type { Key } from "./theory";

/** Zoveel eigen templates hoogstens. */
export const MAX_TEMPLATES = 50;
/** Een template groter dan dit (plug-ins met een grote toestand) gaat niet mee. */
export const MAX_TEMPLATE_BYTES = 2_000_000;

/** Wat een template van een project bewaart. */
export interface TemplateData {
  key: Key;
  bpm: number;
  /** Tempo- en maatsoortwisselingen (src/lib/tempoMap.ts). */
  tempos?: TempoPoint[];
  meters?: MeterPoint[];
  sampleRate?: ProjectRate;
  /** Delen met naam en lengte; akkoorden en tekst niet. */
  sections: { name: string; bars: number }[];
  tracks: TrackSpec[];
  mix?: SongData["mix"];
  soloSafe?: string[];
  /** Alleen als "met MIDI- en drumblokken" aan stond. */
  drumClips?: SongData["drumClips"];
  midiClips?: SongData["midiClips"];
}

export interface ProjectTemplate {
  id: string;
  name: string;
  builtIn?: boolean;
  data: TemplateData;
}

export interface TemplateSync {
  own: ProjectTemplate[];
  /** Id's die op een computer zijn weggegooid; die komen nergens meer terug. */
  deleted: string[];
}

const MAX_DELETED = 200;
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** Eén spoor zoals het in een template hoort: niet scherp, geen takes. */
function cleanTrack(t: TrackSpec): TrackSpec {
  const c: TrackSpec = { ...t, armed: false };
  delete c.hiddenTakes;
  return c;
}

/** Alleen wat klopt (ook de server gebruikt dit). */
export function cleanTemplateData(x: unknown): TemplateData | null {
  if (!obj(x) || !Array.isArray(x.tracks)) return null;
  const tracks = (x.tracks as unknown[])
    .filter((t): t is TrackSpec => obj(t) && typeof t.id === "string" && typeof t.name === "string")
    .slice(0, 512)
    .map((t) => cleanTrack({ ...t, id: t.id.slice(0, 64), name: t.name.slice(0, 60), channel: typeof t.channel === "number" ? t.channel : 0, armed: false }));
  const k = obj(x.key) && typeof x.key.tonic === "string" && (x.key.mode === "major" || x.key.mode === "minor") ? (x.key as unknown as Key) : null;
  const key = (k && keyFromId(`${k.tonic}-${k.mode}`)) ?? { tonic: "C", mode: "major" as const };
  const bpm = typeof x.bpm === "number" && isFinite(x.bpm) ? Math.max(30, Math.min(300, x.bpm)) : 120;
  const sampleRate = (PROJECT_RATES as readonly number[]).includes(x.sampleRate as number) ? (x.sampleRate as ProjectRate) : undefined;
  const sections = Array.isArray(x.sections)
    ? (x.sections as unknown[])
        .filter((s): s is { name: string; bars: number } => obj(s) && typeof s.name === "string" && typeof s.bars === "number")
        .slice(0, 64)
        .map((s) => ({ name: s.name.slice(0, 40), bars: Math.max(1, Math.min(999, Math.round(s.bars))) }))
    : [];
  const ids = new Set(tracks.map((t) => t.id));
  const perTrack = (m: unknown) => (obj(m) ? Object.fromEntries(Object.entries(m).filter(([k, v]) => ids.has(k) && Array.isArray(v))) : undefined);
  const out: TemplateData = { key, bpm, sections: sections.length ? sections : [{ name: "A", bars: 16 }], tracks };
  if (sampleRate) out.sampleRate = sampleRate;
  const isNum = (v: unknown): v is number => typeof v === "number" && isFinite(v);
  const tempos = Array.isArray(x.tempos) ? cleanTempos((x.tempos as unknown[]).filter((p): p is TempoPoint => obj(p) && isNum(p.bar) && isNum(p.bpm)).slice(0, 1000)) : [];
  const meters = Array.isArray(x.meters) ? cleanMeters((x.meters as unknown[]).filter((p): p is MeterPoint => obj(p) && isNum(p.bar) && isNum(p.num) && isNum(p.den)).slice(0, 1000)) : [];
  if (tempos.length) out.tempos = tempos;
  if (meters.length) out.meters = meters;
  if (obj(x.mix)) out.mix = x.mix as SongData["mix"];
  if (Array.isArray(x.soloSafe)) out.soloSafe = (x.soloSafe as unknown[]).filter((s): s is string => typeof s === "string" && ids.has(s));
  const drum = perTrack(x.drumClips);
  const midi = perTrack(x.midiClips);
  if (drum && Object.keys(drum).length) out.drumClips = drum as SongData["drumClips"];
  if (midi && Object.keys(midi).length) out.midiClips = midi as SongData["midiClips"];
  return out;
}

export function cleanTemplates(x: unknown): ProjectTemplate[] {
  if (!Array.isArray(x)) return [];
  const out: ProjectTemplate[] = [];
  for (const t of x.slice(0, MAX_TEMPLATES)) {
    if (!obj(t) || typeof t.id !== "string" || typeof t.name !== "string") continue;
    const data = cleanTemplateData(t.data);
    if (!data || JSON.stringify(data).length > MAX_TEMPLATE_BYTES) continue;
    out.push({ id: t.id.slice(0, 40), name: t.name.slice(0, 60), data });
  }
  return out;
}

export function cleanTemplateSync(x: unknown): TemplateSync {
  const o = obj(x) ? x : {};
  const deleted = Array.isArray(o.deleted) ? (o.deleted as unknown[]).filter((d): d is string => typeof d === "string").map((d) => d.slice(0, 40)).slice(-MAX_DELETED) : [];
  return { own: cleanTemplates(o.own), deleted };
}

/** Samenvoegen zonder iets kwijt te raken; bij hetzelfde id wint `b`, weggooien telt overal. */
export function mergeTemplates(a: TemplateSync, b: TemplateSync): TemplateSync {
  const deleted = [...new Set([...a.deleted, ...b.deleted])].slice(-MAX_DELETED);
  const gone = new Set(deleted);
  const byId = new Map<string, ProjectTemplate>();
  for (const t of [...a.own, ...b.own]) if (!gone.has(t.id)) byId.set(t.id, t);
  return { own: [...byId.values()].slice(0, MAX_TEMPLATES), deleted };
}

/** Een open project als template: alles behalve opnames; blokken alleen met `withClips`. */
export function templateFromSong(d: SongData, withClips: boolean): TemplateData {
  const tracks = (d.tracks ?? []).map(cleanTrack);
  const ids = new Set(tracks.map((t) => t.id));
  const only = <T,>(m: Record<string, T> | undefined) => (m ? Object.fromEntries(Object.entries(m).filter(([k]) => ids.has(k))) : undefined);
  const out: TemplateData = {
    key: d.key,
    bpm: d.bpm ?? 92,
    sections: d.sections.map((s) => ({ name: s.name, bars: s.bars.length })),
    tracks,
  };
  if (d.tempos?.length) out.tempos = d.tempos;
  if (d.meters?.length) out.meters = d.meters;
  if (d.sampleRate) out.sampleRate = d.sampleRate;
  if (d.mix) out.mix = JSON.parse(JSON.stringify(d.mix));
  if (d.soloSafe?.length) out.soloSafe = d.soloSafe.filter((s) => ids.has(s));
  if (withClips) {
    const drum = only(d.drumClips);
    const midi = only(d.midiClips);
    if (drum && Object.keys(drum).length) out.drumClips = drum;
    if (midi && Object.keys(midi).length) out.midiClips = midi;
  }
  return JSON.parse(JSON.stringify(out));
}

/**
 * Een nieuw project uit een template: elk spoor een nieuw id (en alles wat ernaar
 * wijst mee: groep, sends, blokken, solo safe), zodat twee projecten uit hetzelfde
 * template nooit iets delen. Een samplerate uit het formulier wint.
 */
export function songFromTemplate(t: TemplateData, opts: { sampleRate?: ProjectRate; newId?: () => string } = {}): SongData {
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const map = new Map(t.tracks.map((tr) => [tr.id, newId()]));
  const to = (id: string) => map.get(id) ?? id;
  const tracks: TrackSpec[] = t.tracks.map((tr) => {
    const c: TrackSpec = JSON.parse(JSON.stringify(tr));
    c.id = to(tr.id);
    if (c.group) c.group = to(c.group);
    if (c.sends) c.sends = c.sends.filter((s) => map.has(s.to)).map((s) => ({ ...s, to: to(s.to) }));
    return c;
  });
  const remap = <T,>(m: Record<string, T> | undefined) => (m ? Object.fromEntries(Object.entries(m).filter(([k]) => map.has(k)).map(([k, v]) => [to(k), JSON.parse(JSON.stringify(v)) as T])) : undefined);
  const sections: Section[] = t.sections.map((s, i) => ({ id: `s${i}`, name: s.name, bars: bars(s.bars) }));
  const d: SongData = { key: { ...t.key }, bpm: t.bpm, sections, tracks };
  if (t.tempos?.length) d.tempos = t.tempos.map((p) => ({ ...p }));
  if (t.meters?.length) d.meters = t.meters.map((m) => ({ ...m }));
  const rate = opts.sampleRate ?? t.sampleRate;
  if (rate) d.sampleRate = rate;
  if (t.mix) d.mix = JSON.parse(JSON.stringify(t.mix));
  if (t.soloSafe?.length) d.soloSafe = t.soloSafe.filter((s) => map.has(s)).map(to);
  const drum = remap(t.drumClips);
  const midi = remap(t.midiClips);
  if (drum && Object.keys(drum).length) d.drumClips = drum;
  if (midi && Object.keys(midi).length) d.midiClips = midi;
  return d;
}
