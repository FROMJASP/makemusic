// Samenstellen: uit je opnames per maat kiezen wat je houdt, en dat als één
// doorlopend stuk horen. De opnames blijven onaangeraakt op schijf; wat je
// kiest is niet meer dan een lijstje maatnummers.

import { audioContext } from "./audio";
import { getTake } from "./takeStore";
import type { Take } from "@/db/schema";

/** Een aaneengesloten stuk uit één opname, in maten van het hele stuk. */
export interface Slice {
  take: Take;
  /** Eerste en laatste maat, allebei meegerekend. */
  from: number;
  to: number;
}

const BEATS_PER_BAR = 4;

/** Hoe lang één maat duurt in de opname zelf, op het tempo van toen. */
function barSeconds(take: Take): number {
  return (BEATS_PER_BAR * 60) / (take.bpm || 92);
}

/**
 * De keuze per maat samentrekken tot zo min mogelijk stukken: twintig maten
 * uit dezelfde take zijn één stuk, niet twintig.
 */
export function slicesFrom(
  comp: Record<string, string> | undefined,
  takes: Take[],
  from: number,
  to: number,
): Slice[] {
  const byId = new Map(takes.map((t) => [t.id, t]));
  const out: Slice[] = [];
  for (let bar = from; bar <= to; bar++) {
    const take = byId.get(comp?.[String(bar)] ?? "");
    if (!take) continue;
    const last = out[out.length - 1];
    if (last && last.take.id === take.id && last.to === bar - 1) last.to = bar;
    else out.push({ take, from: bar, to: bar });
  }
  return out;
}

/** Welke maten een opname beslaat, allebei meegerekend. */
export function takeRange(take: Take): { from: number; to: number } {
  const count = take.barCount > 0 ? take.barCount : 1;
  return { from: take.startBar, to: take.startBar + count - 1 };
}

export function takeCovers(take: Take, bar: number): boolean {
  const { from, to } = takeRange(take);
  return bar >= from && bar <= to;
}

const buffers = new Map<string, Promise<AudioBuffer>>();

/** Een opname ophalen en uitpakken. Eén keer per opname, daarna uit de kast. */
function bufferFor(ctx: AudioContext, id: string): Promise<AudioBuffer> {
  let pending = buffers.get(id);
  if (!pending) {
    // Eerst op deze computer kijken; dat is waar nieuwe opnames staan. Oudere
    // opnames van voor die tijd staan nog op de server.
    pending = getTake(id)
      .then(async (local) => {
        if (local) return local.arrayBuffer();
        const res = await fetch(`/api/takes/${id}`);
        if (!res.ok) throw new Error("opname staat niet op deze computer");
        return res.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data));
    buffers.set(id, pending);
  }
  return pending;
}

/** Staat het geluid van deze opname op deze computer of op de server? */
export async function takeIsHere(take: Take): Promise<boolean> {
  if (take.file) return true;
  return (await getTake(take.id)) !== null;
}

export function forgetTake(id: string) {
  buffers.delete(id);
  peaks.delete(id);
}

const peaks = new Map<string, Promise<number[][]>>();

/**
 * De omtrek van een opname per kanaal, samengeperst tot een vast aantal
 * stapeltjes. Eén rij voor mono, twee voor stereo, zodat je in het blokje ziet
 * wat je hebt opgenomen. Het scheelt ook de hele golf in het geheugen houden.
 */
export async function peaksFor(id: string, buckets: number): Promise<number[][]> {
  const key = `${id}:${buckets}`;
  let pending = peaks.get(key);
  if (!pending) {
    pending = audioContext()
      .then((ctx) => bufferFor(ctx, id))
      .then((buffer) => {
        const lanes: number[][] = [];
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          const data = buffer.getChannelData(ch);
          const per = Math.max(1, Math.floor(data.length / buckets));
          const out: number[] = [];
          for (let b = 0; b < buckets; b++) {
            let peak = 0;
            const start = b * per;
            for (let i = start; i < start + per && i < data.length; i++) {
              const v = Math.abs(data[i]);
              if (v > peak) peak = v;
            }
            out.push(peak);
          }
          lanes.push(out);
        }
        return lanes;
      });
    peaks.set(key, pending);
  }
  return pending;
}

/** Eén opname op zichzelf horen, van begin tot eind. */
export async function playTake(id: string, onDone: () => void): Promise<CompTransport | null> {
  const ctx = await audioContext();
  const buffer = await bufferFor(ctx, id);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = onDone;
  source.start();
  return {
    stop() {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // al klaar
      }
      onDone();
    },
  };
}

export interface CompTransport {
  stop(): void;
}

/**
 * De gekozen stukken achter elkaar afspelen. Elk stuk houdt zijn eigen tempo
 * aan, want dat is het tempo waarop je het speelde; de stukken komen kop aan
 * staart te liggen. Aan de naden een fluistering van vervaging, anders hoor je
 * een tik waar het ene stuk in het andere overgaat.
 */
export interface CompOptions {
  /** Wanneer maat `originBar` klinkt, in de tijd van de geluidscontext. */
  startAt: number;
  /** Vanaf welke maat er gespeeld wordt. */
  originBar: number;
  /** Hoe lang één maat duurt in het stuk zoals het nu staat. */
  barDur: number;
  /** Volume als factor (1 is ongewijzigd), voor de fader van een spoor. */
  gain?: number;
  /** Panorama van -1 (links) tot 1 (rechts). */
  pan?: number;
  /**
   * Waar het heen gaat. Met een kanaal van het mengpaneel doet dat de fader en
   * de pan, en dan worden `gain` en `pan` hier niet gebruikt.
   */
  out?: AudioNode;
}

/**
 * De gekozen stukken op hun plek in het arrangement laten klinken. Elk stuk
 * ligt op de maat waar het hoort, dus het loopt gelijk met de akkoorden en de
 * klik. Aan de naden een fluistering van vervaging, anders hoor je een tik waar
 * het ene stuk in het andere overgaat.
 *
 * Nam je een stuk op een ander tempo op, dan wordt het niet opgerekt: het klinkt
 * zoals je het speelde en kan binnen zijn maten uit de pas gaan lopen.
 */
export async function playComp(
  slices: Slice[],
  opts: CompOptions,
  onBar: (bar: number | null) => void,
  onTick?: (bar: number) => void,
): Promise<CompTransport | null> {
  if (!slices.length) return null;
  const ctx = await audioContext();

  const decoded = await Promise.all(slices.map((s) => bufferFor(ctx, s.take.id)));

  const master = ctx.createGain();
  master.gain.value = opts.out ? 1 : (opts.gain ?? 1);
  if (opts.out) {
    master.connect(opts.out);
  } else if (opts.pan) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
    master.connect(panner);
    panner.connect(ctx.destination);
  } else {
    master.connect(ctx.destination);
  }

  const fade = 0.008;
  const start = Math.max(opts.startAt, ctx.currentTime + 0.05);
  const sources: AudioBufferSourceNode[] = [];
  let last = start;

  slices.forEach((slice, i) => {
    const buffer = decoded[i];
    // Waar in het bestand deze maat begint. Dat rekent met het tempo waarop de
    // opname gemaakt is; de plek in het arrangement rekent met het tempo van nu.
    // De verschuiving haalt de vertraging van het opnemen eruit. Positief is:
    // sla het begin van het bestand over. Negatief kan ook, en dan begint het
    // stuk later te klinken in plaats van dat het bestand eerder ingaat.
    const want = (slice.from - slice.take.startBar) * barSeconds(slice.take) +
      slice.take.offsetMs / 1000;
    const offset = Math.max(0, want);
    const wait = Math.max(0, -want);
    const at = start + (slice.from - opts.originBar) * opts.barDur + wait;
    const length = (slice.to - slice.from + 1) * opts.barDur - wait;
    const playFor = Math.min(length, Math.max(0, buffer.duration - offset));
    last = Math.max(last, at + Math.max(0, length));
    if (playFor <= 0.01) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + fade);
    gain.gain.setValueAtTime(1, at + playFor - fade);
    gain.gain.linearRampToValueAtTime(0, at + playFor);
    source.connect(gain);
    gain.connect(master);
    source.start(at, offset, playFor);
    sources.push(source);
  });

  let raf = 0;

  function follow() {
    const now = ctx.currentTime;
    if (now >= last) {
      onBar(null);
      return;
    }
    const bars = (now - start) / opts.barDur;
    if (bars >= 0) {
      onBar(opts.originBar + Math.floor(bars));
      onTick?.(bars);
    }
    raf = requestAnimationFrame(follow);
  }
  follow();

  return {
    stop() {
      cancelAnimationFrame(raf);
      sources.forEach((s) => {
        try {
          s.stop();
        } catch {
          // al klaar
        }
      });
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      onBar(null);
    },
  };
}

/**
 * Regions van één spoor afspelen, van maat `from` tot maat `to`. Elke region
 * klinkt op zijn plek met zijn eigen stuk uit het bestand, zijn fades en zijn
 * volume. Begint het afspelen midden in een region, dan begint het geluid daar
 * ook, met de fade op de stand van dat moment.
 */
export async function playRegions(
  regions: import("./regions").Region[],
  opts: { startAt: number; originBar: number; barDur: number; from: number; to: number; out: AudioNode },
): Promise<CompTransport | null> {
  const ctx = await audioContext();
  const live = regions.filter((r) => r.start < opts.to && r.start + r.length / opts.barDur > opts.from);
  if (!live.length) return null;
  const decoded = await Promise.all(live.map((r) => bufferFor(ctx, r.takeId).catch(() => null)));
  const master = ctx.createGain();
  master.connect(opts.out);
  const sources: AudioBufferSourceNode[] = [];
  const now = ctx.currentTime;
  const edge = 0.004; // een paar milliseconden, tegen tikken aan de randen

  live.forEach((r, i) => {
    const buffer = decoded[i];
    if (!buffer) return;
    // Waar we in de region instappen en hoe lang hij nog klinkt.
    const into = Math.max(0, (opts.from - r.start) * opts.barDur);
    const until = Math.min(r.length, (opts.to - r.start) * opts.barDur);
    if (until - into <= 0.005) return;
    const at = opts.startAt + (r.start - opts.originBar) * opts.barDur + into;
    const offset = r.offset + into;
    if (offset >= buffer.duration) return;
    const dur = Math.min(until - into, buffer.duration - offset);
    const begin = Math.max(at, now);
    const skip = begin - at;

    const g = ctx.createGain();
    const level = Math.pow(10, (r.gainDb ?? 0) / 20);
    const env = (t: number) => {
      let v = 1;
      if (r.fadeIn > 0 && t < r.fadeIn) v = Math.min(v, t / r.fadeIn);
      if (r.fadeOut > 0 && t > r.length - r.fadeOut) v = Math.min(v, Math.max(0, (r.length - t) / r.fadeOut));
      return v * level;
    };
    // De fades als rechte lijnen, vanaf waar we instappen.
    const t0 = into + skip;
    const t1 = into + dur;
    g.gain.setValueAtTime(0, begin);
    g.gain.linearRampToValueAtTime(env(t0), begin + edge);
    const points = [r.fadeIn, r.length - r.fadeOut].filter((p) => p > t0 + edge && p < t1 - edge).sort((a, b) => a - b);
    for (const p of points) g.gain.linearRampToValueAtTime(env(p), begin + (p - t0));
    g.gain.linearRampToValueAtTime(env(t1 - edge), begin + (t1 - t0) - edge);
    g.gain.linearRampToValueAtTime(0, begin + (t1 - t0));

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(g);
    g.connect(master);
    src.start(begin, offset + skip, Math.max(0.005, dur - skip));
    sources.push(src);
  });

  return {
    stop() {
      sources.forEach((s) => {
        try {
          s.stop();
        } catch {
          // al klaar
        }
      });
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    },
  };
}
