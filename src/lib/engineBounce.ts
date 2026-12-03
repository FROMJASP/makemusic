"use client";

// Exporteren via de motor van de app, voor projecten met plug-ins van anderen:
// die klinken alleen in de app, dus de export van de browser (bounce.ts) kan
// ze niet uitrekenen. De motor rekent het stuk offline door dezelfde keten als
// bij afspelen (plug-ins in hun offline-stand, met latentiecompensatie); hier
// worden er dezelfde bestanden van gemaakt als bij de gewone export.

import { engine } from "@/lib/engine";
import { buildSpec } from "@/lib/nativeSpec";
import { ensureEngine, stemsFor, syncTakes } from "@/lib/nativePlayback";
import type { BounceOptions } from "@/lib/bounce";
import { timeMap } from "@/lib/tempoMap";
import { tracksOf, type SongData } from "@/lib/song";
import { engineInstrument } from "@/lib/midi";
import { isElastic } from "@/lib/regions";

/** Of een project een plug-in van anderen in een insert heeft (dan exporteert de motor). */
export function usesPlugins(song: SongData): boolean {
  return [...tracksOf(song).flatMap((t) => t.inserts ?? []), ...(song.mix?.masterInserts ?? [])].some((e) => e.type === "plugin" && !e.bypass);
}

/**
 * Of een project een instrument in de motor iets laat spelen (eigen synth of plug-in, met MIDI-noten of
 * patroonblokken): dat klinkt alleen in de motor, dus dan exporteert de motor. De drumkit kan de browser zelf.
 */
export function usesMidi(song: SongData): boolean {
  return tracksOf(song).some(
    (t) => !!engineInstrument(t, song) && ((song.midiClips?.[t.id] ?? []).some((c) => c.notes.length > 0) || (!!t.drums && (song.drumClips?.[t.id]?.length ?? 0) > 0)),
  );
}

/** Of een project elastische of getransponeerde regions heeft: die rekent alleen de motor (docs/stretch.md). */
export function usesStretch(song: SongData): boolean {
  const ids = new Set(tracksOf(song).map((t) => t.id));
  return Object.entries(song.regions ?? {}).some(([id, list]) => ids.has(id) && list.some(isElastic));
}

/**
 * Eén weergave door de motor, op zijn eigen samplerate (de export zet hem daarna om met de
 * resampler van audioOut.ts). `audible` kiest wat meeklinkt (een stem: het spoor en zijn groep).
 */
export async function renderViaEngine(o: BounceOptions, audible: (id: string) => boolean, click: boolean): Promise<{ ch: Float32Array[]; sampleRate: number }> {
  const takes = o.takes;
  const info = await ensureEngine(false);
  const sr = info.sampleRate;
  const stems = await stemsFor(o.song, takes, sr, new Set(), audible, true);
  const spec = buildSpec({ song: o.song, takes, audible, stems, fx: true });
  const stemIds = new Set(Object.values(stems).flatMap((x) => (x ? [x.sampleId] : [])));
  await syncTakes(spec.tracks.flatMap((t) => t.regions.map((r) => r.takeId)).filter((id) => !stemIds.has(id)), sr);
  const map = timeMap(o.song);
  // De klik van de export volgt de tempokaart van het project.
  await engine.setTempo(map.toEngine());
  const from = Math.round(map.sec(o.from) * sr);
  const frames = Math.ceil((map.secBetween(o.from, o.to) + o.tail) * sr);
  const raw = new Float32Array(await engine.bounce(spec, from, frames, click));
  return { ch: [raw.slice(0, frames), raw.slice(frames, frames * 2)], sampleRate: sr };
}

/** Wie bij een stem van `part` meeklinkt in de motor: het spoor, zijn leden (een groep) en zijn groep. */
export function stemAudible(song: SongData, part: string): (id: string) => boolean {
  const tracks = tracksOf(song);
  const groupOf = (id: string) => {
    const g = tracks.find((t) => t.id === id)?.group;
    return g && tracks.some((t) => t.id === g && t.kind === "group") ? g : null;
  };
  return (id) => id === part || groupOf(id) === part || groupOf(part) === id;
}
