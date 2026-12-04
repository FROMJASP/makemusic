"use client";

// Freeze, bounce in place en bewerken zoals AudioSuite (docs/offline.md). Alles rekent
// de motor van de app (engine/src/edit.rs, BounceJob met een tap); hier wordt van de
// uitkomst een nieuwe take gemaakt, in de browseropslag of in `Audio Files` van een
// projectmap. Het origineel blijft altijd staan: de studio legt alleen andere regions
// neer, en undo zet ze terug.

import type { Take } from "@/db/schema";
import { engine, type EditOp } from "@/lib/engine";
import { buildSpec, freezeKey, tapSpec } from "@/lib/nativeSpec";
import { ensureEngine, stemsFor, syncTakes } from "@/lib/nativePlayback";
import type { ProjectBackend } from "@/lib/projectStore";
import { totalBars, tracksOf, type Freeze, type SongData } from "@/lib/song";
import { timeMap } from "@/lib/tempoMap";
import type { Region } from "@/lib/regions";
import type { Effect } from "@/lib/effects";

/** Zoveel seconden na het eind van het stuk rekent een freeze door (de staart van een galm). */
export const FREEZE_TAIL = 5;

/** De take van een freeze hoort bij geen spoor (anders telt hij als opname van dat spoor). */
export const FREEZE_TRACK = "__freeze";

export interface OfflineCtx {
  song: SongData;
  takes: Take[];
  store: ProjectBackend;
  songId: string;
}

/** Wat de motor teruggeeft: 8 bytes (monsters, kanalen), dan de wav of het pad in de projectmap. */
export function madeAudio(buf: ArrayBuffer): { frames: number; channels: number; rest: Uint8Array } {
  const v = new DataView(buf);
  return { frames: v.getUint32(0, true), channels: v.getUint32(4, true), rest: new Uint8Array(buf, 8) };
}

/** De motor laten rekenen en de uitkomst als geluid van `row` bewaren. */
async function keep(store: ProjectBackend, row: Take, run: (dir?: string, name?: string) => Promise<ArrayBuffer>): Promise<{ frames: number; channels: number }> {
  let got = { frames: 0, channels: 0 };
  if (store.engineTake) {
    await store.engineTake(row, async (dir, name) => {
      const m = madeAudio(await run(dir, name));
      got = m;
      return new TextDecoder().decode(m.rest);
    });
    return got;
  }
  const m = madeAudio(await run());
  await store.putAudio(row, new Blob([m.rest.slice() as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
  return { frames: m.frames, channels: m.channels };
}

/** Het stuk zonder freeze op dit spoor (een nieuwe freeze rekent altijd live). */
function unfrozen(song: SongData, trackId: string): SongData {
  return { ...song, tracks: tracksOf(song).map((t) => (t.id === trackId ? { ...t, freeze: undefined } : t)) };
}

/**
 * Spoor `trackId` van maat `from` tot `to` (plus `tail` seconden) uitrekenen na zijn inserts en
 * instrument, vóór fader en pan, als nieuwe take.
 */
async function renderTrack(ctx: OfflineCtx, song: SongData, trackId: string, from: number, to: number, tail: number, meta: { name: string; trackId: string }, trim = false): Promise<{ take: Take; seconds: number; channels: number }> {
  const info = await ensureEngine(false);
  const sr = info.sampleRate;
  const solo = (id: string) => id === trackId;
  const stems = await stemsFor(song, ctx.takes, sr, new Set(), solo, true);
  const spec = tapSpec(buildSpec({ song, takes: ctx.takes, audible: solo, stems, fx: true }), trackId);
  const stemIds = new Set(Object.values(stems).flatMap((x) => (x ? [x.sampleId] : [])));
  await syncTakes(spec.tracks.flatMap((t) => t.regions.map((r) => r.takeId)).filter((id) => !stemIds.has(id)), sr);
  const map = timeMap(song);
  await engine.setTempo(map.toEngine());
  const a = Math.round(map.sec(from) * sr);
  const frames = Math.ceil((map.secBetween(from, to) + tail) * sr);
  const row = await ctx.store.addTake({
    songId: ctx.songId,
    trackId: meta.trackId,
    name: meta.name,
    durationMs: (frames / sr) * 1000,
    startBar: Math.floor(from),
    barCount: Math.max(1, Math.ceil(to - Math.floor(from))),
    bpm: map.bpmAt(from),
    lap: 0,
    mime: "audio/wav",
    offsetMs: 0,
  });
  if (!row) throw new Error("take");
  const got = await keep(ctx.store, row, (dir, name) => engine.renderTake({ spec, from: a, frames, track: trackId, ...(trim ? { keep: Math.ceil(map.secBetween(from, to) * sr) } : {}), take: row.id, dir, name }));
  return { take: row, seconds: got.frames / sr, channels: got.channels };
}

/** Freeze: het hele spoor vanaf het begin tot het eind van het stuk plus de staart. */
export async function freezeTrack(ctx: OfflineCtx, trackId: string, name: string): Promise<{ take: Take; freeze: Freeze }> {
  const song = unfrozen(ctx.song, trackId);
  const tr = tracksOf(song).find((t) => t.id === trackId);
  if (!tr) throw new Error("spoor");
  const r = await renderTrack(ctx, song, trackId, 0, totalBars(song), FREEZE_TAIL, { name, trackId: FREEZE_TRACK });
  return { take: r.take, freeze: { takeId: r.take.id, key: freezeKey(song, tr), seconds: r.seconds } };
}

/**
 * Bounce in place: het spoor (of alleen `regionIds` erop) van maat `from` tot `to` met zijn
 * inserts erin, als nieuwe take op dat spoor. Wie hem neerlegt bepaalt de studio.
 */
export async function bounceTrack(ctx: OfflineCtx, trackId: string, from: number, to: number, tail: number, name: string, regionIds?: ReadonlySet<string>): Promise<{ take: Take; seconds: number; channels: number }> {
  let song = unfrozen(ctx.song, trackId);
  if (regionIds) {
    // Alleen de gekozen stukken klinken (MIDI- en drumblokken op het spoor gaan mee als ze gekozen zijn).
    const keepIn = <T extends { id: string }>(list: T[] | undefined) => (list ?? []).filter((x) => regionIds.has(x.id));
    song = {
      ...song,
      regions: { ...song.regions, [trackId]: keepIn(song.regions?.[trackId]) },
      midiClips: { ...song.midiClips, [trackId]: keepIn(song.midiClips?.[trackId]) },
      drumClips: { ...song.drumClips, [trackId]: keepIn(song.drumClips?.[trackId]) },
    };
  }
  // De staart alleen zo lang als er nog iets klinkt (anders wordt het stuk langer van stilte).
  return renderTrack(ctx, song, trackId, from, to, tail, { name, trackId }, tail > 0);
}

/**
 * Consolideren (stap 7 van docs/regions-ux.md): de gekozen regions van maat `from` tot `to` als één nieuw bestand,
 * droog (zonder inserts), met hun fades, volume en clip gain erin. Voor stukken die niet naadloos aansluiten.
 */
export async function consolidateRegions(ctx: OfflineCtx, trackId: string, from: number, to: number, regionIds: ReadonlySet<string>, name: string): Promise<{ take: Take; seconds: number; channels: number }> {
  const base = unfrozen(ctx.song, trackId);
  const keepIn = <T extends { id: string }>(list: T[] | undefined) => (list ?? []).filter((x) => regionIds.has(x.id));
  const song: SongData = {
    ...base,
    tracks: tracksOf(base).map((t) => (t.id === trackId ? { ...t, inserts: [], instrument: undefined } : t)),
    regions: { ...base.regions, [trackId]: keepIn(base.regions?.[trackId]) },
    midiClips: { ...base.midiClips, [trackId]: [] },
    drumClips: { ...base.drumClips, [trackId]: [] },
  };
  return renderTrack(ctx, song, trackId, from, to, 0, { name, trackId });
}

/** De take van effecten per region hoort bij geen spoor (regionFx.ts). */
export const REGION_FX_TRACK = "__regionfx";

/**
 * Effecten per region (stap 9e van docs/regions-ux.md): het hele bestand `takeId` door `chain`, even lang, als nieuwe
 * take. Een los spoor met alleen die keten en één region over het hele bestand; de tap neemt het op na de inserts.
 */
export async function renderRegionFx(ctx: OfflineCtx, takeId: string, chain: Effect[], name: string): Promise<Take> {
  const src = ctx.takes.find((t) => t.id === takeId);
  if (!src) throw new Error("take");
  const seconds = Math.max(0.01, src.durationMs / 1000);
  const id = "__rfx";
  // Vast tempo 120 in 4/4: een maat is 2 s, dus de region en de lengte liggen precies op de seconden van het bestand.
  const song: SongData = {
    ...ctx.song,
    bpm: 120,
    tempos: [],
    meters: [],
    tape: false,
    tracks: [{ id, name, channel: 0, armed: false, stereo: true, inserts: chain }],
    regions: { [id]: [{ id: "r", takeId, start: 0, offset: 0, length: seconds, fadeIn: 0, fadeOut: 0 }] },
    midiClips: {},
    drumClips: {},
    mix: { ...ctx.song.mix, masterInserts: [], masterAutomation: undefined },
  };
  const r = await renderTrack(ctx, song, id, 0, seconds / 2, 0, { name, trackId: REGION_FX_TRACK }, true);
  return r.take;
}

/** Wat een bewerking in de naam van de nieuwe take zet. */
export type EditKind = "normalize" | "reverse" | "gain" | "fadeIn" | "fadeOut";

/**
 * Bewerken zoals AudioSuite: het stuk van region `r` uit zijn take, met `ops`, als nieuwe take.
 * Geeft de take; de studio legt de region erop (offset 0, zelfde lengte en plek).
 */
export async function editRegionAudio(ctx: OfflineCtx, r: Region, ops: EditOp[], name: string): Promise<Take> {
  const info = await ensureEngine(false);
  const sr = info.sampleRate;
  const src = ctx.takes.find((t) => t.id === r.takeId);
  if (!src) throw new Error("take");
  await syncTakes([r.takeId], sr);
  const from = Math.round(r.offset * sr);
  const to = from + Math.max(1, Math.round(r.length * sr));
  const row = await ctx.store.addTake({
    songId: ctx.songId,
    trackId: src.trackId,
    name,
    durationMs: ((to - from) / sr) * 1000,
    startBar: src.startBar,
    barCount: src.barCount,
    bpm: src.bpm,
    lap: 0,
    mime: "audio/wav",
    offsetMs: 0,
  });
  if (!row) throw new Error("take");
  await keep(ctx.store, row, (dir, n) => engine.editTake({ source: r.takeId, from, to, ops, take: row.id, dir, name: n }));
  return row;
}

/** Stilte weghalen: instellingen zoals in Pro Tools (drempel, kortste stilte, kortste stuk, marge). */
export interface StripOptions {
  thresholdDb: number;
  minSilence: number;
  minSound: number;
  pad: number;
}
export const STRIP_DEFAULT: StripOptions = { thresholdDb: -48, minSilence: 0.25, minSound: 0.05, pad: 0.02 };

/** De stukken met geluid in region `r`, als (van, tot) in seconden in het bestand. */
export async function soundParts(r: Region, o: StripOptions = STRIP_DEFAULT): Promise<[number, number][]> {
  const info = await ensureEngine(false);
  const sr = info.sampleRate;
  await syncTakes([r.takeId], sr);
  const from = Math.round(r.offset * sr);
  const to = from + Math.max(1, Math.round(r.length * sr));
  const parts = await engine.takeSoundParts({ take: r.takeId, from, to, ...o });
  return parts.map(([a, b]) => [a / sr, b / sr]);
}
