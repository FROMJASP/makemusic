// Strook-presets (docs/strippresets.md, lijst uit docs/gaten.md stap 3): een hele kanaalstrook bewaren en terugzetten,
// zoals Channel Strip Settings in Logic en Track Presets in Cubase. Een strook is de inserts (met de toestand van een
// plug-in van anderen), de sends, fader, pan en fase. Geen geluid, geen regions, geen instrument, geen automation.
// Sends en sidechains wijzen naar een spoor: we bewaren ook zijn naam, zodat ze in een ander project het spoor met die
// naam vinden; anders vallen ze weg. Zonder React, ook gebruikt door de server (/api/prefs via presetClean.ts).

import { parseFx } from "./automation";
import { EFFECTS, type Effect, type EffectType } from "./effects";
import type { Send } from "./sends";
import type { TrackSpec } from "./song";

/** Zoveel strook-presets hoogstens, en zo groot (een plug-in kan veel toestand hebben). */
export const MAX_STRIPS = 100;
export const MAX_STRIP_BYTES = 2_000_000;

export interface StripSend extends Send {
  /** De naam van het spoor dat ontving, om het in een ander project terug te vinden. */
  toName?: string;
}
export interface StripData {
  inserts: (Effect & { sidechainName?: string })[];
  sends: StripSend[];
  volumeDb: number;
  pan: number;
  phase?: boolean;
}
export interface StripPreset {
  id: string;
  name: string;
  strip: StripData;
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

/** De strook van een spoor, los van het project (namen naast de id's van sends en sidechains). */
export function stripFrom(tr: TrackSpec, tracks: readonly TrackSpec[]): StripData {
  const nameOf = (id: string) => tracks.find((t) => t.id === id)?.name;
  return {
    inserts: structuredClone(tr.inserts ?? []).map((fx) => (fx.sidechain ? { ...fx, sidechainName: nameOf(fx.sidechain.from) } : fx)),
    sends: structuredClone(tr.sends ?? []).map((x) => ({ ...x, toName: nameOf(x.to) })),
    volumeDb: tr.volumeDb ?? 0,
    pan: tr.pan ?? 0,
    ...(tr.phase ? { phase: true } : {}),
  };
}

/**
 * Een strook op een spoor: alles van de strook vervangt wat er stond. Effecten en sends krijgen nieuwe id's
 * (`newId`). Een send of sidechain zoekt zijn spoor op id, dan op naam (niet het spoor zelf); niet gevonden: weg.
 * Automation van de oude inserts gaat weg, volume- en panlijnen blijven.
 */
export function applyStrip(tr: TrackSpec, strip: StripData, tracks: readonly TrackSpec[], newId: () => string): TrackSpec {
  const others = tracks.filter((t) => t.id !== tr.id);
  const find = (id: string, name?: string) => (others.some((t) => t.id === id) ? id : others.find((t) => name !== undefined && t.name === name)?.id ?? null);
  const inserts: Effect[] = strip.inserts.map(({ sidechainName, ...fx }) => {
    const out: Effect = { ...structuredClone(fx), id: newId() };
    if (out.sidechain) {
      const from = find(out.sidechain.from, sidechainName);
      if (from) out.sidechain = { ...out.sidechain, from };
      else delete out.sidechain;
    }
    return out;
  });
  const sends: Send[] = strip.sends.flatMap(({ toName, ...x }) => {
    const to = find(x.to, toName);
    return to ? [{ ...x, id: newId(), to }] : [];
  });
  const next: TrackSpec = { ...tr, inserts, sends, volumeDb: strip.volumeDb, pan: strip.pan };
  if (strip.phase) next.phase = true;
  else delete next.phase;
  if (!inserts.length) delete next.inserts;
  if (!sends.length) delete next.sends;
  if (tr.automation) {
    const auto = Object.fromEntries(Object.entries(tr.automation).filter(([k]) => !parseFx(k) && !k.startsWith("send:")));
    if (Object.keys(auto).length) next.automation = auto;
    else delete next.automation;
  }
  return next;
}

/** Wat er bewaard staat, opgeschoond: bekende effectsoorten, getallen binnen hun bereik. Null als het niets is. */
export function cleanStrip(x: unknown): StripData | null {
  if (!obj(x)) return null;
  const inserts = (Array.isArray(x.inserts) ? x.inserts : [])
    .filter((e): e is Effect & { sidechainName?: string } => obj(e) && typeof e.id === "string" && typeof e.type === "string" && (e.type as string) in EFFECTS && obj(e.params))
    .slice(0, 10)
    .map((e) => ({ ...e, type: e.type as EffectType }));
  const sends = (Array.isArray(x.sends) ? x.sends : [])
    .filter((s): s is StripSend => obj(s) && typeof s.id === "string" && typeof s.to === "string")
    .slice(0, 16)
    .map((s) => ({
      id: s.id, to: s.to,
      ...(typeof s.toName === "string" ? { toName: s.toName.slice(0, 60) } : {}),
      ...(typeof s.db === "number" ? { db: num(s.db, 0, -144, 12) } : {}),
      ...(typeof s.pan === "number" ? { pan: num(s.pan, 0, -1, 1) } : {}),
      ...(s.pre ? { pre: true } : {}),
      ...(s.off ? { off: true } : {}),
    }));
  return { inserts, sends, volumeDb: num(x.volumeDb, 0, -144, 12), pan: num(x.pan, 0, -1, 1), ...(x.phase === true ? { phase: true } : {}) };
}

export function cleanStrips(x: unknown): StripPreset[] {
  if (!Array.isArray(x)) return [];
  const out: StripPreset[] = [];
  for (const p of x.slice(0, MAX_STRIPS)) {
    if (!obj(p) || typeof p.id !== "string" || typeof p.name !== "string" || !p.name.trim()) continue;
    const strip = cleanStrip(p.strip);
    if (!strip || JSON.stringify(strip).length > MAX_STRIP_BYTES) continue;
    out.push({ id: p.id.slice(0, 40), name: p.name.trim().slice(0, 60), strip });
  }
  return out;
}

