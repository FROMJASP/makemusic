"use client";

// Exporteren via de motor van de app, voor projecten met plug-ins van anderen:
// die klinken alleen in de app, dus de export van de browser (bounce.ts) kan
// ze niet uitrekenen. De motor rekent het stuk offline door dezelfde keten als
// bij afspelen (plug-ins in hun offline-stand, met latentiecompensatie); hier
// worden er dezelfde bestanden van gemaakt als bij de gewone export.

import type { Take } from "@/db/schema";
import { engine } from "@/lib/engine";
import { buildSpec } from "@/lib/nativeSpec";
import { ensureEngine, stemsFor, syncTakes } from "@/lib/nativePlayback";
import { applyLoudness, peakDb, type BounceOptions, type LoudDone } from "@/lib/bounce";
import { timeMap } from "@/lib/tempoMap";
import { tracksOf, type SongData } from "@/lib/song";
import { engineInstrument } from "@/lib/midi";
import { isElastic } from "@/lib/regions";
import { encodeWav, type PcmSource } from "@/lib/wav";
import { zipStore } from "@/lib/zip";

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

const safe = (name: string) => name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "OhMyDAW";

/** Een PCM-bron zoals encodeWav en peakDb hem willen. */
function pcm(l: Float32Array, r: Float32Array, sampleRate: number): PcmSource & AudioBuffer {
  return { numberOfChannels: 2, length: l.length, sampleRate, getChannelData: (c: number) => (c ? r : l) } as unknown as PcmSource & AudioBuffer;
}

/** Naar een andere samplerate (de motor rekent op zijn eigen), met de resampler van de browser. */
async function resample(l: Float32Array, r: Float32Array, from: number, to: number): Promise<[Float32Array, Float32Array]> {
  if (from === to) return [l, r];
  const ctx = new OfflineAudioContext(2, Math.ceil((l.length * to) / from), to);
  const buf = ctx.createBuffer(2, l.length, from);
  buf.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
  buf.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  return [out.getChannelData(0), out.getChannelData(1)];
}

async function renderPart(o: BounceOptions, takes: Take[], audible: (id: string) => boolean, click: boolean): Promise<[Float32Array, Float32Array, number]> {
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
  const [l, r] = await resample(raw.subarray(0, frames), raw.subarray(frames, frames * 2), sr, o.sampleRate);
  return [l, r, o.sampleRate];
}

/** Zoals `bounce` in bounce.ts, maar door de motor. */
export async function bounceViaEngine(
  o: BounceOptions,
  title: string,
  stems: boolean,
  names: { chords: string; click: string; mix: string },
  onStep?: (label: string) => void,
): Promise<{ file: Blob; name: string; peak: number; loud?: LoudDone | null }> {
  const takes = o.takes;
  onStep?.(names.mix);
  const [ml, mr, sr] = await renderPart(o, takes, o.audible, o.click);
  const mix = pcm(ml, mr, sr);
  const loud = applyLoudness(mix, o.loudness);
  const peak = peakDb(mix);
  const base = safe(title);
  if (!stems) return { file: new Blob([encodeWav(mix, o.bits) as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), name: `${base}.wav`, peak, loud };
  const files = [{ name: `${base} - ${names.mix}.wav`, data: encodeWav(mix, o.bits) }];
  const tracks = tracksOf(o.song);
  const groupOf = (id: string) => {
    const g = tracks.find((t) => t.id === id)?.group;
    return g && tracks.some((t) => t.id === g && t.kind === "group") ? g : null;
  };
  // Een stem: het spoor (en bij een groep zijn leden), door zijn groep, zoals de gewone export.
  const parts = tracks.filter((t) => o.audible(t.id)).map((t) => ({ id: t.id, name: t.name }));
  let n = 1;
  for (const part of parts) {
    onStep?.(part.name);
    const only = (id: string) => id === part.id || groupOf(id) === part.id || groupOf(part.id) === id;
    const [l, r] = await renderPart(o, takes, only, false);
    if (peakDb(pcm(l, r, sr)) < -120) continue; // een lege stem is ruis in je map
    files.push({ name: `${base} - ${String(n++).padStart(2, "0")} ${safe(part.name)}.wav`, data: encodeWav(pcm(l, r, sr), o.bits) });
  }
  if (o.click) {
    onStep?.(names.click);
    const [l, r] = await renderPart(o, takes, (id) => id === "__click", true);
    files.push({ name: `${base} - ${String(n++).padStart(2, "0")} ${safe(names.click)}.wav`, data: encodeWav(pcm(l, r, sr), o.bits) });
  }
  return { file: new Blob([zipStore(files) as Uint8Array<ArrayBuffer>], { type: "application/zip" }), name: `${base} stems.zip`, peak, loud };
}
