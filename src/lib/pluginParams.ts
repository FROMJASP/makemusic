// Parameters van plug-ins van anderen (docs/automation-modes.md, stap 4b): de lijst die de host meldt (CLAP, VST3, AU),
// per insert-id, met de laatste waarde. Alles genormaliseerd 0..1, zoals de host ze krijgt; een lijn heet
// `fx:<insert-id>:<parameter-id>` met het id als getal. Zonder React, zodat automation.ts en de verify-scripts het lezen.

export interface PluginParam {
  id: number;
  name: string;
  /** Standaard en waarde nu, 0..1. */
  def: number;
  value: number;
  /** Aantal stappen (0: traploos). */
  steps: number;
}

const cache = new Map<string, PluginParam[]>();
const listeners = new Set<() => void>();
let version = 0;

const bump = () => {
  version++;
  for (const f of listeners) f();
};

/** De parameters van een insert, of undefined als de host ze (nog) niet gaf. */
export const pluginParamsOf = (effectId: string): PluginParam[] | undefined => cache.get(effectId);

export function setPluginParams(effectId: string, list: PluginParam[]) {
  cache.set(effectId, list);
  bump();
}

/** Een nieuwe waarde (uit een aanraking): alleen de cache, zonder iedereen te wekken. */
export function setPluginParamValue(effectId: string, id: number, v: number) {
  const p = cache.get(effectId)?.find((x) => x.id === id);
  if (p) p.value = v;
}

export function forgetPluginParams(keep: Set<string>) {
  let changed = false;
  for (const k of cache.keys()) if (!keep.has(k)) changed = cache.delete(k) || changed;
  if (changed) bump();
}

export const subscribePluginParams = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const pluginParamsVersion = () => version;

/** Of de parameter van een lijn een plug-in-parameter is (een getal). */
export const isPluginParam = (param: string) => /^\d+$/.test(param);

/** Afronding van een parameter: per stap als hij trappen heeft, anders fijn. */
export const pluginStep = (steps: number) => (steps > 0 ? 1 / steps : 0.001);
