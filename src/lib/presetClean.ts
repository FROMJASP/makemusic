// Presets voor de eigen effecten (effectenlijst stap 6, docs/presets.md): een instelling van een effect bewaren en
// terugzetten, ingebouwd en eigen. Een preset is alleen de waarden van de schuiven (`params`), nooit de toestand van
// een plug-in van anderen (die hebben hun eigen presets) of een geleerd ruisprofiel. Zonder React of localStorage, zodat
// de server (/api/prefs) dezelfde regels gebruikt als het scherm (src/lib/presets.ts), net als templateClean.ts.

import { EFFECTS, type Effect, type EffectType } from "./effects";
import { cleanStrips, MAX_STRIPS, type StripPreset } from "./stripPreset";
import { cleanChains, MAX_CHAINS, type ChainPreset } from "./chainClean";
import { cleanExportPresets, MAX_EXPORT_PRESETS, type ExportPreset } from "./exportPresets";

/** Zoveel eigen presets hoogstens (alle effecten samen). */
export const MAX_PRESETS = 500;
const MAX_DELETED = 500;

export interface FxPreset {
  id: string;
  name: string;
  type: EffectType;
  /** Alleen de waarden die afwijken mogen ontbreken: wat ontbreekt is de standaard van het effect. */
  params: Record<string, number>;
  builtIn?: boolean;
}

export interface PresetSync {
  own: FxPreset[];
  /** Strook-presets (stripPreset.ts): op dezelfde opslag, dezelfde lijst weggegooide id's. */
  strips?: StripPreset[];
  /** Chains (chainClean.ts, docs/rack.md): ook hier, met dezelfde lijst weggegooide id's. */
  chains?: ChainPreset[];
  /** Export-presets (exportPresets.ts): ook op dezelfde opslag. */
  exports?: ExportPreset[];
  /** Id's die op een computer zijn weggegooid; die komen nergens meer terug. */
  deleted: string[];
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Parameters die nooit in een preset zitten en bij terugzetten blijven staan: de toonsoort van Tune hoort bij het stuk,
 * niet bij de klank.
 */
export const KEEP: Partial<Record<EffectType, string[]>> = { tune: ["key", "scale"] };
const kept = (type: EffectType, key: string) => !!KEEP[type]?.includes(key);
const specsOf = (type: EffectType) => (EFFECTS[type] ?? []).filter((s) => !kept(type, s.key));

/** Effecten met presets: alle eigen effecten (een plug-in van anderen heeft zijn eigen). */
export const hasPresets = (type: EffectType) => type !== "plugin" && type !== "hwinsert" && EFFECTS[type]?.length > 0;

/** Alleen de parameters die het effect kent, als eindig getal, binnen zijn bereik. */
export function cleanParams(type: EffectType, x: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!obj(x) || !hasPresets(type)) return out;
  for (const s of specsOf(type)) {
    const v = x[s.key];
    if (typeof v === "number" && Number.isFinite(v)) out[s.key] = Math.max(s.min, Math.min(s.max, v));
  }
  return out;
}

/** Alle parameters: de standaard van het effect met de preset eroverheen. */
export function fullParams(type: EffectType, params: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of specsOf(type)) out[s.key] = s.def;
  return { ...out, ...cleanParams(type, params) };
}

/** Of twee instellingen van hetzelfde effect gelijk zijn (ontbrekend is de standaard). */
export function sameParams(type: EffectType, a: Record<string, number>, b: Record<string, number>): boolean {
  const fa = fullParams(type, a);
  const fb = fullParams(type, b);
  return specsOf(type).every((s) => Math.abs(fa[s.key] - fb[s.key]) < 1e-9);
}

/** De eerste preset die precies de instelling van dit effect is, of null. */
export function matchPreset(type: EffectType, params: Record<string, number>, list: FxPreset[]): FxPreset | null {
  return list.find((p) => p.type === type && sameParams(type, p.params, params)) ?? null;
}

/** Een preset op een effect: alle parameters van de preset (ontbrekend de standaard), behalve wat blijft (`KEEP`). */
export function applyPreset(effect: Effect, preset: Pick<FxPreset, "type" | "params">): Effect {
  if (preset.type !== effect.type) return effect;
  const keep = Object.fromEntries((KEEP[effect.type] ?? []).filter((k) => k in effect.params).map((k) => [k, effect.params[k]]));
  return { ...effect, params: { ...fullParams(effect.type, preset.params), ...keep } };
}

export function cleanPresets(x: unknown): FxPreset[] {
  if (!Array.isArray(x)) return [];
  const out: FxPreset[] = [];
  for (const p of x.slice(0, MAX_PRESETS)) {
    if (!obj(p) || typeof p.id !== "string" || typeof p.name !== "string" || typeof p.type !== "string") continue;
    const type = p.type as EffectType;
    if (!(type in EFFECTS) || !hasPresets(type)) continue;
    const name = p.name.trim().slice(0, 60);
    if (!name) continue;
    out.push({ id: p.id.slice(0, 40), name, type, params: cleanParams(type, p.params) });
  }
  return out;
}

export function cleanPresetSync(x: unknown): PresetSync {
  const o = obj(x) ? x : {};
  const deleted = Array.isArray(o.deleted) ? (o.deleted as unknown[]).filter((d): d is string => typeof d === "string").map((d) => d.slice(0, 40)).slice(-MAX_DELETED) : [];
  const strips = cleanStrips(o.strips);
  const chains = cleanChains(o.chains);
  const exports = cleanExportPresets(o.exports);
  return { own: cleanPresets(o.own), ...(strips.length ? { strips } : {}), ...(chains.length ? { chains } : {}), ...(exports.length ? { exports } : {}), deleted };
}

/** Samenvoegen zonder iets kwijt te raken; bij hetzelfde id wint `b`, weggooien telt overal. */
export function mergePresets(a: PresetSync, b: PresetSync): PresetSync {
  const deleted = [...new Set([...a.deleted, ...b.deleted])].slice(-MAX_DELETED);
  const gone = new Set(deleted);
  const byId = new Map<string, FxPreset>();
  for (const p of [...a.own, ...b.own]) if (!gone.has(p.id)) byId.set(p.id, p);
  const strips = new Map<string, StripPreset>();
  for (const p of [...(a.strips ?? []), ...(b.strips ?? [])]) if (!gone.has(p.id)) strips.set(p.id, p);
  const exports = new Map<string, ExportPreset>();
  for (const p of [...(a.exports ?? []), ...(b.exports ?? [])]) if (!gone.has(p.id)) exports.set(p.id, p);
  const chains = new Map<string, ChainPreset>();
  for (const p of [...(a.chains ?? []), ...(b.chains ?? [])]) if (!gone.has(p.id)) chains.set(p.id, p);
  return {
    own: [...byId.values()].slice(0, MAX_PRESETS),
    ...(strips.size ? { strips: [...strips.values()].slice(0, MAX_STRIPS) } : {}),
    ...(chains.size ? { chains: [...chains.values()].slice(0, MAX_CHAINS) } : {}),
    ...(exports.size ? { exports: [...exports.values()].slice(0, MAX_EXPORT_PRESETS) } : {}),
    deleted,
  };
}
