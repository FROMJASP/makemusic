// De geschiedenis voor ongedaan maken (Undo history, zoals Pro Tools en Logic).
// Elke stap bewaart de stand van vóór een wijziging en, als de code dat meegaf, een
// korte naam. Zonder naam leidt `describeChange` er een af uit het verschil tussen
// twee standen ("Move region", "Fader Guitar"). Geen React hier: in verify:theory.

import { diff, type Op } from "./songPatch";
import type { SongData } from "./song";

export interface Step {
  /** De stand van vóór de wijziging. */
  data: SongData;
  /** Wat de wijziging was; zonder: afgeleid. */
  label?: string;
}

export interface History {
  /** Oudste eerst; `past[k].label` is de wijziging van `past[k].data` naar de volgende stand. */
  past: Step[];
  /** Een stapel: de laatste is de eerstvolgende redo; `label` is de wijziging die naar `data` leidt. */
  future: Step[];
  at: number;
  /** De naam van de laatste wijziging, zodat een andere soort niet samengevoegd wordt. */
  last?: string;
}

export const HISTORY_MAX = 50;

export function newHistory(): History {
  return { past: [], future: [], at: 0 };
}

/**
 * De stand van vóór een wijziging bewaren. Wijzigingen kort achter elkaar (een fader
 * slepen, een rij akkoorden typen) zijn samen één stap, tenzij ze een andere naam hebben.
 */
export function remember(h: History, current: SongData, label?: string, now = performance.now()) {
  if (now - h.at > 600 || label !== h.last || !h.past.length) {
    h.past.push({ data: current, label });
    if (h.past.length > HISTORY_MAX) h.past.shift();
  }
  h.at = now;
  h.last = label;
  h.future = [];
}

/** Eén stap terug of vooruit; geeft de nieuwe stand, of null als er niets is. */
export function step(h: History, current: SongData, back: boolean): SongData | null {
  const from = back ? h.past : h.future;
  const to = back ? h.future : h.past;
  const s = from.pop();
  if (!s) return null;
  to.push({ data: current, label: s.label });
  h.at = 0;
  h.last = undefined;
  return s.data;
}

/**
 * Naar stap `target` in de lijst (0 = zoals geopend, `past.length` = nu). Geeft de
 * nieuwe stand, of null als het al daar is.
 */
export function jump(h: History, current: SongData, target: number): SongData | null {
  let cur = current;
  let moved = false;
  while (h.past.length > target) {
    cur = step(h, cur, true)!;
    moved = true;
  }
  while (h.past.length < target && h.future.length) {
    cur = step(h, cur, false)!;
    moved = true;
  }
  return moved ? cur : null;
}

export interface Row {
  label: string;
  /** Deze stap is gedaan (staat vóór of op de huidige plek). */
  done: boolean;
}

/** Een cache per paar standen: afleiden loopt het hele project door. */
const cache = new WeakMap<SongData, { after: SongData; label: string }>();
function labelOf(before: SongData, after: SongData, given?: string): string {
  if (given) return given;
  const hit = cache.get(before);
  if (hit && hit.after === after) return hit.label;
  const label = describeChange(before, after);
  cache.set(before, { after, label });
  return label;
}

/**
 * De stappen voor het venster: elke rij is een wijziging, de eerste rij (index 0) is
 * de stand bij openen. Rij `i` brengt je met `jump(h, cur, i)` naar na die wijziging.
 */
export function historyRows(h: History, current: SongData): Row[] {
  const states = [...h.past.map((x) => x.data), current, ...[...h.future].reverse().map((x) => x.data)];
  const labels = [...h.past.map((x) => x.label), ...[...h.future].reverse().map((x) => x.label)];
  const rows: Row[] = [];
  for (let i = 0; i < labels.length; i++) rows.push({ label: labelOf(states[i], states[i + 1], labels[i]), done: i < h.past.length });
  return rows;
}

// ---------------------------------------------------------------- een naam afleiden

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** Wat er per spoor aan een eigenschap veranderde, als naam. */
const TRACK_FIELDS: Record<string, string> = {
  volumeDb: "Fader", pan: "Pan", name: "Rename", color: "Color", inserts: "Insert", sends: "Send", automation: "Automation",
  autoMode: "Automation mode", hidden: "Hide", group: "Group", collapsed: "Fold group", height: "Track height", armed: "Arm",
  instrument: "Instrument", freeze: "Freeze", phase: "Phase", input: "Input", stereo: "Input", recSafe: "Record safe", drums: "Drum kit",
  hiddenTakes: "Hide take", gainDb: "Input gain", midiIn: "MIDI input",
};

function trackChange(a: SongData, b: SongData, ops: Op[]): string {
  const ta = a.tracks ?? [];
  const tb = b.tracks ?? [];
  const ia = new Set(ta.map((t) => t.id));
  const ib = new Set(tb.map((t) => t.id));
  const added = tb.filter((t) => !ia.has(t.id));
  const gone = ta.filter((t) => !ib.has(t.id));
  if (added.length && !gone.length) return added.every((t) => t.kind === "group") ? "Add group" : `Add ${plural(added.length, "track")}`;
  if (gone.length && !added.length) return `Delete ${plural(gone.length, "track")}`;
  if (added.length || gone.length) return "Tracks";
  if (ta.map((t) => t.id).join() !== tb.map((t) => t.id).join()) return "Move track";
  // Per veld welke sporen veranderden.
  const fields = new Map<string, Set<number>>();
  for (const op of ops) {
    if (op.p[0] !== "tracks") continue;
    if (op.p.length < 3) {
      // Een heel spoor (of de lijst) vervangen: vergelijk de velden zelf.
      const i = typeof op.p[1] === "number" ? op.p[1] : -1;
      const list = i >= 0 ? [i] : tb.map((_, k) => k);
      for (const k of list) for (const f of new Set([...Object.keys(ta[k] ?? {}), ...Object.keys(tb[k] ?? {})])) {
        const x = (ta[k] as unknown as Record<string, unknown>)?.[f];
        const y = (tb[k] as unknown as Record<string, unknown>)?.[f];
        if (JSON.stringify(x) !== JSON.stringify(y)) (fields.get(f) ?? fields.set(f, new Set()).get(f)!).add(k);
      }
      continue;
    }
    const f = String(op.p[2]);
    (fields.get(f) ?? fields.set(f, new Set()).get(f)!).add(op.p[1] as number);
  }
  if (!fields.size) return "Tracks";
  const [field, idx] = [...fields.entries()].sort((x, y) => y[1].size - x[1].size)[0];
  const n = idx.size;
  const name = tb[[...idx][0]]?.name ?? "";
  if (field === "name") return `Rename ${plural(n, "track")}`;
  if (field === "hidden") return `${tb[[...idx][0]]?.hidden ? "Hide" : "Show"} ${plural(n, "track")}`;
  if (field === "automation") {
    const op = ops.find((o) => o.p[0] === "tracks" && o.p[2] === "automation");
    const key = op?.p[3];
    const what = key === "volume" ? "Volume" : key === "pan" ? "Pan" : "Automation";
    return n === 1 ? `${what} ${name}` : `${what} (${n} tracks)`;
  }
  const word = TRACK_FIELDS[field] ?? "Edit";
  return n === 1 ? `${word} ${name}`.trim() : `${word} (${n} tracks)`;
}

/** Wat er met regions (of blokken) gebeurde, als naam. */
function pieceChange(a: Record<string, { id: string }[]> | undefined, b: Record<string, { id: string }[]> | undefined, noun: string): string {
  let added = 0, gone = 0;
  const moved = new Set<string>();
  for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    const la = a?.[k] ?? [];
    const lb = b?.[k] ?? [];
    const ma = new Map(la.map((x) => [x.id, x as unknown as Record<string, unknown>]));
    const mb = new Map(lb.map((x) => [x.id, x as unknown as Record<string, unknown>]));
    for (const id of mb.keys()) if (!ma.has(id)) added++;
    for (const id of ma.keys()) if (!mb.has(id)) gone++;
    for (const [id, y] of mb) {
      const x = ma.get(id);
      if (!x) continue;
      for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) if (JSON.stringify(x[f]) !== JSON.stringify(y[f])) moved.add(f);
    }
  }
  // Knippen: één weg, twee erbij (of één erbij en een korter).
  if (added && gone && added > gone) return "Split";
  if (added && !gone) return added === 1 && moved.size ? "Split" : `Add ${plural(added, noun)}`;
  if (gone && !added) return `Delete ${plural(gone, noun)}`;
  if (added || gone) return `Edit ${noun}s`;
  if (moved.has("fadeIn") || moved.has("fadeOut")) return moved.has("start") ? "Crossfade" : "Fade";
  if (moved.has("offset") || moved.has("length") || moved.has("bars")) return `Trim ${noun}`;
  if (moved.has("start")) return `Move ${noun}`;
  if (moved.has("gainDb")) return "Region gain";
  if (moved.has("elastic")) return "Time stretch";
  if (moved.has("pitch")) return "Transpose";
  if (moved.has("notes")) return "Edit notes";
  return `Edit ${noun}`;
}

const TOP: Record<string, string> = {
  bpm: "Tempo", tempos: "Tempo", meters: "Time signature", key: "Key", tape: "Tape mode", sampleRate: "Sample rate",
  removedTakes: "Delete take", clipNames: "Rename clip", captured: "Capture", comps: "Comp", compByTrack: "Comp", comp: "Comp", video: "Video",
  soloSafe: "Solo safe", questKeys: "Key",
};

/** Een korte naam voor de wijziging van `a` naar `b` (Engels, zoals de rest van de app). */
export function describeChange(a: SongData, b: SongData): string {
  const ops = diff(a, b).filter((o) => o.p[0] !== "studio" && o.p[0] !== "loop");
  if (!ops.length) return "Edit";
  const tops = new Set(ops.map((o) => String(o.p[0])));
  // Een spoor erbij of eraf neemt zijn regions en blokken mee: het spoor telt.
  if (tops.has("tracks")) {
    const t = trackChange(a, b, ops);
    if (t !== "Tracks" || tops.size === 1) return t;
  }
  if (tops.has("regions")) return pieceChange(a.regions, b.regions, "region");
  if (tops.has("drumClips") || tops.has("midiClips")) {
    const r = pieceChange({ ...(a.drumClips ?? {}), ...(a.midiClips ?? {}) }, { ...(b.drumClips ?? {}), ...(b.midiClips ?? {}) }, "clip");
    return r;
  }
  if (tops.has("sections")) {
    const sa = a.sections, sb = b.sections;
    if (sa.length !== sb.length) return sb.length > sa.length ? "Add section" : "Delete section";
    if (sa.some((x, i) => x.bars.length !== sb[i].bars.length)) return "Song length";
    if (sa.some((x, i) => x.name !== sb[i].name)) return "Rename section";
    return "Chords";
  }
  if (tops.has("mix")) {
    const ma = (a.mix ?? {}) as Record<string, unknown>;
    const mb = (b.mix ?? {}) as Record<string, unknown>;
    const p = ["mix", [...new Set([...Object.keys(ma), ...Object.keys(mb)])].find((k) => JSON.stringify(ma[k]) !== JSON.stringify(mb[k]))];
    if (p[1] === "masterDb") return "Fader Master";
    if (p[1] === "masterInserts") return "Insert Master";
    if (p[1] === "masterAutomation") return "Automation Master";
    if (p[1] === "masterAutoMode") return "Automation mode Master";
    if (p[1] === "click") return "Click";
    return "Mix";
  }
  for (const k of tops) if (TOP[k]) {
    if (k === "clipNames") {
      const n = new Set([...Object.keys(a.clipNames ?? {}), ...Object.keys(b.clipNames ?? {})].filter((id) => a.clipNames?.[id] !== b.clipNames?.[id])).size;
      return `Rename ${plural(n, "clip")}`;
    }
    return TOP[k];
  }
  return "Edit";
}
