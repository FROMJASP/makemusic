// ARA (docs/ara.md): een ARA-plug-in (Melodyne, RX, VocAlign) als eerste insert van een spoor ziet alle regions van dat
// spoor en maakt hun geluid zelf. Hier het model dat de motor aan de plug-in geeft: bronnen (takes), regions in
// seconden, tempo en maatsoort. Geen React: scripts/verify-ara.ts.

import type { Take } from "@/db/schema";
import type { Effect, PluginRef } from "./effects";
import { heardRegions } from "./regions";
import { totalBars, type SongData, type TrackSpec } from "./song";
import type { TimeMap } from "./tempoMap";

export interface AraSource {
  id: string;
  name: string;
  /** Vult de motor in (het bestand van de take). */
  path: string;
}
export interface AraRegion {
  id: string;
  source: string;
  name: string;
  /** Op de tijdlijn, in seconden. */
  start: number;
  duration: number;
  /** In de take, in seconden. */
  offset: number;
}
export interface AraModel {
  name: string;
  sources: AraSource[];
  regions: AraRegion[];
  /** (seconde, kwartnoot) per maat. */
  tempo: [number, number][];
  /** (teller, noemer, kwartnoot). */
  signatures: [number, number, number][];
}

/** Kenmerken van een plug-in die ARA kan (CLAP; VST3 en AU melden het later ook zo). */
export const araFeature = (features: readonly string[] | undefined) => !!features?.some((f) => f === "ara:supported" || f === "ara:required");

/** Is dit insert een ARA-plug-in? */
export const isAraEffect = (e: Effect | undefined): e is Effect & { plugin: PluginRef } => !!e && e.type === "plugin" && !!e.plugin?.ara && !e.bypass;

/** De ARA-plug-in van een spoor: alleen als eerste insert, en niet op een groep. */
export function araInsert(tr: TrackSpec): (Effect & { plugin: PluginRef }) | null {
  if (tr.kind === "group") return null;
  const first = tr.inserts?.[0];
  return isAraEffect(first) ? first : null;
}

/** Het model van een spoor met een ARA-plug-in: zijn hoorbare regions (zonder gedempte), elke take één bron. */
export function araModel(song: SongData, tr: TrackSpec, takes: Take[], firstTrackId: string, map: TimeMap): AraModel {
  const regions = heardRegions(song, takes, tr.id, firstTrackId);
  const names = new Map(takes.map((t) => [t.id, t.name]));
  const sources: AraSource[] = [];
  for (const r of regions) {
    if (!sources.some((s) => s.id === r.takeId)) sources.push({ id: r.takeId, name: names.get(r.takeId) ?? r.takeId, path: "" });
  }
  const bars = Math.max(1, Math.ceil(totalBars(song))) + 1;
  const tempo: [number, number][] = [];
  for (let b = 0; b <= bars; b++) tempo.push([round(map.sec(b)), round(map.qAt(b))]);
  const meters = map.meters.length && map.meters[0].bar === 0 ? map.meters : [{ bar: 0, num: 4, den: 4 }, ...map.meters];
  return {
    name: tr.name,
    sources,
    regions: regions.map((r) => ({ id: r.id, source: r.takeId, name: names.get(r.takeId) ?? "", start: round(map.sec(r.start)), duration: round(r.length), offset: round(r.offset) })),
    tempo,
    signatures: meters.map((m) => [m.num, m.den, round(map.qAt(m.bar))]),
  };
}

const round = (x: number) => Math.round(x * 1e9) / 1e9;
