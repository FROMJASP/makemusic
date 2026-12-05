// Chains als bestand (docs/rack.md): de keten van een spoor, los van het project, om te bewaren, te laden en te
// delen als `.omdchain`. Alleen JSON met vaste velden. Een bestand van iemand anders is niet te vertrouwen, dus alles
// gaat hier doorheen: bekende effectsoorten, getallen binnen hun bereik, korte platte tekst, toestand van plug-ins
// alleen als base64, nooit een pad (een plug-in wordt op deze computer opgezocht met formaat en id), nooit code.
// Zonder React of localStorage: ook de server (/api/prefs, en straks delen) gebruikt dit.

import { EFFECTS, type Effect, type EffectType, type PluginRef } from "./effects";
import { MIDI_FX_PARAMS, MIDI_FX_TYPES, type MidiFx, type MidiFxType } from "./midiFx";
import type { TrackSpec } from "./song";

export const CHAIN_FORMAT = "ohmydaw-chain";
export const CHAIN_VERSION = 1;
/** Een bestand hoogstens (toestand van plug-ins kan groot zijn). */
export const MAX_CHAIN_FILE = 8_000_000;
/** Een chain in je eigen lijst (localStorage en account) hoogstens; grotere laad je als bestand. */
export const MAX_CHAIN_BYTES = 2_000_000;
export const MAX_CHAINS = 100;
export const MAX_CHAIN_INSERTS = 32;
const MAX_STATE = 6_000_000;
const PROFILE_BINS = 513;
const PLUGIN_FORMATS = ["clap", "vst3", "au"] as const;

/** Een plug-in in een chain: geen pad, alleen wat hem op een andere computer terugvindt. */
export interface ChainPlugin {
  format: (typeof PLUGIN_FORMATS)[number];
  id: string;
  name: string;
  vendor: string;
  version?: string;
}
export interface ChainInsert {
  type: EffectType;
  bypass?: boolean;
  params: Record<string, number>;
  plugin?: ChainPlugin;
  /** Toestand van een plug-in van anderen (base64, van de plug-in zelf). */
  state?: string;
  ab?: { on: "a" | "b"; other: { params: Record<string, number>; state?: string } };
  /** Sidechain op naam van het spoor: bij laden het spoor met die naam, anders geen sidechain. */
  sidechain?: { fromName: string; pre?: boolean };
  /** Ruisprofiel van de ruisonderdrukking. */
  profile?: number[];
}
export interface ChainData {
  format: typeof CHAIN_FORMAT;
  v: number;
  name: string;
  /** Van een instrumentspoor (dan met zijn MIDI-effecten) of een gewoon spoor. */
  kind: "audio" | "instrument";
  inserts: ChainInsert[];
  midiFx?: MidiFx[];
}
export interface ChainPreset {
  id: string;
  name: string;
  chain: ChainData;
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Platte tekst: geen stuurtekens of richtingstekens, geen tags, ingekort. */
export function plain(x: unknown, max: number): string {
  if (typeof x !== "string") return "";
  return x
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, max);
}
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
const state = (x: unknown): string | undefined => (typeof x === "string" && x.length <= MAX_STATE && x.length % 4 === 0 && B64.test(x) ? x : undefined);

/** Alleen parameters die het effect kent, binnen hun bereik. */
function params(type: EffectType, x: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!obj(x)) return out;
  for (const s of EFFECTS[type] ?? []) {
    const v = x[s.key];
    if (fin(v)) out[s.key] = Math.max(s.min, Math.min(s.max, v));
  }
  return out;
}

function plugin(x: unknown): ChainPlugin | undefined {
  if (!obj(x)) return undefined;
  const format = typeof x.format === "string" ? (x.format.toLowerCase() as ChainPlugin["format"]) : null;
  const id = plain(x.id, 200);
  if (!format || !PLUGIN_FORMATS.includes(format) || !id) return undefined;
  const version = plain(x.version, 40);
  return { format, id, name: plain(x.name, 120) || id, vendor: plain(x.vendor, 120), ...(version ? { version } : {}) };
}

function insert(x: unknown): ChainInsert | null {
  if (!obj(x) || typeof x.type !== "string" || !(x.type in EFFECTS)) return null;
  const type = x.type as EffectType;
  const out: ChainInsert = { type, params: params(type, x.params) };
  if (x.bypass === true) out.bypass = true;
  if (type === "plugin") {
    const p = plugin(x.plugin);
    if (!p) return null;
    out.plugin = p;
    const st = state(x.state);
    if (st) out.state = st;
  }
  if (obj(x.ab) && (x.ab.on === "a" || x.ab.on === "b") && obj(x.ab.other)) {
    const st = type === "plugin" ? state(x.ab.other.state) : undefined;
    out.ab = { on: x.ab.on, other: { params: params(type, x.ab.other.params), ...(st ? { state: st } : {}) } };
  }
  if ((type === "comp" || type === "plugin") && obj(x.sidechain)) {
    const fromName = plain(x.sidechain.fromName, 60);
    if (fromName) out.sidechain = { fromName, ...(x.sidechain.pre === true ? { pre: true } : {}) };
  }
  if (type === "denoise" && Array.isArray(x.profile) && x.profile.length === PROFILE_BINS && x.profile.every(fin)) {
    out.profile = (x.profile as number[]).map((v) => Math.max(0, Math.min(1e6, v)));
  }
  return out;
}

function midiFx(x: unknown): MidiFx[] {
  if (!Array.isArray(x)) return [];
  const out: MidiFx[] = [];
  for (const m of x.slice(0, 16)) {
    if (!obj(m) || typeof m.type !== "string" || !MIDI_FX_TYPES.includes(m.type as MidiFxType)) continue;
    const type = m.type as MidiFxType;
    const p: Record<string, number> = {};
    for (const s of MIDI_FX_PARAMS[type]) {
      const v = obj(m.p) ? m.p[s.key] : undefined;
      if (fin(v)) p[s.key] = Math.max(s.min, Math.min(s.max, v));
    }
    out.push({ id: `m${out.length + 1}`, type, p, ...(m.off === true ? { off: true } : {}) });
  }
  return out;
}

/** Een chain zoals hij binnenkomt (bestand, account) opgeschoond; null als het geen chain is of te groot. */
export function cleanChain(x: unknown): ChainData | null {
  if (!obj(x) || x.format !== CHAIN_FORMAT || !fin(x.v) || x.v < 1) return null;
  const inserts = (Array.isArray(x.inserts) ? x.inserts : []).slice(0, MAX_CHAIN_INSERTS).map(insert).filter((i): i is ChainInsert => !!i);
  const kind = x.kind === "instrument" ? "instrument" : "audio";
  const mf = kind === "instrument" ? midiFx(x.midiFx) : [];
  if (!inserts.length && !mf.length) return null;
  return { format: CHAIN_FORMAT, v: CHAIN_VERSION, name: plain(x.name, 60) || "Chain", kind, inserts, ...(mf.length ? { midiFx: mf } : {}) };
}

/** De keten van een spoor als chain. Plug-ins zonder pad, sidechains op naam, geen ARA-bewerkingen (horen bij regions). */
export function chainFrom(tr: TrackSpec, tracks: readonly TrackSpec[], name: string, isInstrument: boolean): ChainData {
  const nameOf = (id: string) => tracks.find((t) => t.id === id)?.name;
  const raw = {
    format: CHAIN_FORMAT,
    v: CHAIN_VERSION,
    name,
    kind: isInstrument ? "instrument" : "audio",
    inserts: (tr.inserts ?? []).map((e) => ({
      type: e.type,
      bypass: e.bypass,
      params: e.params,
      plugin: e.plugin ? { format: e.plugin.format, id: e.plugin.id, name: e.plugin.name, vendor: e.plugin.vendor, version: e.plugin.version } : undefined,
      state: e.state,
      ab: e.ab,
      sidechain: e.sidechain ? { fromName: nameOf(e.sidechain.from) ?? "", pre: e.sidechain.pre } : undefined,
      profile: e.profile,
    })),
    midiFx: tr.midiFx,
  };
  return cleanChain(raw) ?? { format: CHAIN_FORMAT, v: CHAIN_VERSION, name: plain(name, 60) || "Chain", kind: "audio", inserts: [] };
}

/**
 * Een chain op een spoor: in plaats van de inserts (`replace`) of erachter (`append`). Effecten krijgen nieuwe id's.
 * Een plug-in krijgt het pad van deze computer (`resolve` zoekt met formaat en id); niet gevonden: leeg pad, dan staat
 * hij als ontbrekend in de keten en gaat het geluid erlangs. Sidechains zoeken een ander spoor met die naam.
 */
export function applyChain(
  tr: TrackSpec,
  chain: ChainData,
  tracks: readonly TrackSpec[],
  newId: () => string,
  mode: "replace" | "append",
  resolve: (p: ChainPlugin) => string | null,
  maxInserts: number,
): TrackSpec {
  const others = tracks.filter((t) => t.id !== tr.id);
  const made: Effect[] = chain.inserts.map((c) => {
    const fx: Effect = { id: newId(), type: c.type, params: { ...c.params } };
    if (c.bypass) fx.bypass = true;
    if (c.plugin) {
      const ref: PluginRef = { format: c.plugin.format, path: resolve(c.plugin) ?? "", id: c.plugin.id, name: c.plugin.name, vendor: c.plugin.vendor, ...(c.plugin.version ? { version: c.plugin.version } : {}) };
      fx.plugin = ref;
    }
    if (c.state) fx.state = c.state;
    if (c.ab) fx.ab = structuredClone(c.ab);
    if (c.profile) fx.profile = [...c.profile];
    if (c.sidechain) {
      const from = others.find((t) => t.name === c.sidechain!.fromName)?.id;
      if (from) fx.sidechain = { from, ...(c.sidechain.pre ? { pre: true } : {}) };
    }
    return fx;
  });
  const inserts = (mode === "replace" ? made : [...(tr.inserts ?? []), ...made]).slice(0, maxInserts);
  const next: TrackSpec = { ...tr, inserts };
  if (!inserts.length) delete next.inserts;
  if (chain.midiFx?.length && chain.kind === "instrument") {
    const mf = chain.midiFx.map((m) => ({ ...structuredClone(m), id: newId() }));
    next.midiFx = mode === "replace" ? mf : [...(tr.midiFx ?? []), ...mf];
  }
  // Automation van inserts die er niet meer zijn hoort er niet meer bij.
  if (mode === "replace" && tr.automation) {
    const auto = Object.fromEntries(Object.entries(tr.automation).filter(([k]) => !k.startsWith("fx:") || k.startsWith("fx:inst:")));
    if (Object.keys(auto).length) next.automation = auto;
    else delete next.automation;
  }
  return next;
}

/** Een `.omdchain` lezen. Null als het geen geldige chain is of groter dan `MAX_CHAIN_FILE`. */
export function readChainFile(text: string): ChainData | null {
  if (text.length > MAX_CHAIN_FILE) return null;
  try {
    return cleanChain(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Een chain als `.omdchain` (JSON). */
export function writeChainFile(chain: ChainData): string {
  return JSON.stringify(cleanChain(chain) ?? chain, null, 1);
}

/** Bestandsnaam zonder tekens die een systeem niet wil. */
export const chainFileName = (name: string) => `${(plain(name, 60) || "Chain").replace(/[\\/:*?"|]/g, "-")}.omdchain`;

/** De plug-ins die hier ontbreken (`has` zegt of hij er is), als "Naam (FORMAAT)". */
export function missingIn(chain: ChainData, has: (p: ChainPlugin) => boolean): string[] {
  return [...new Set(chain.inserts.filter((i) => i.plugin && !has(i.plugin)).map((i) => `${i.plugin!.name} (${i.plugin!.format.toUpperCase()})`))];
}

export function cleanChains(x: unknown): ChainPreset[] {
  if (!Array.isArray(x)) return [];
  const out: ChainPreset[] = [];
  for (const p of x.slice(0, MAX_CHAINS)) {
    if (!obj(p) || typeof p.id !== "string") continue;
    const chain = cleanChain(p.chain);
    const name = plain(p.name, 60);
    if (!chain || !name || JSON.stringify(chain).length > MAX_CHAIN_BYTES) continue;
    out.push({ id: p.id.slice(0, 40), name, chain: { ...chain, name } });
  }
  return out;
}
