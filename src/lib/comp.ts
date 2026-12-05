// Samenstellen: uit je opnames per maat kiezen wat je houdt, en dat als één
// doorlopend stuk horen. De opnames blijven onaangeraakt op schijf; wat je
// kiest is niet meer dan een lijstje maatnummers.

import { fadeEnv, fadeKnots } from "./fadeShape";
import { gainKnots, knotGainAt } from "./clipGain";
import { audioElsewhere } from "./audioElsewhere";
import type { TimeMap } from "./tempoMap";
import { audioContext } from "./audio";
import { getTake, hasTake } from "./takeStore";
import type { Take } from "@/db/schema";
import { resample } from "./varispeed";
import { api } from "@/lib/api";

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
        const res = await api(`/api/takes/${id}`);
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
  // Op de tablet staat het geluid bij de app.
  if (audioElsewhere()) return true;
  // Op de server (oude opnames); `file` is bij een projectmap het pad in de map.
  if (take.storage === "server" && take.file) return true;
  return hasTake(take.id);
}

export function forgetTake(id: string) {
  buffers.delete(id);
  // De omtrek staat per resolutie bewaard (id:aantal); die moeten allemaal weg.
  for (const key of [...peaks.keys()]) if (key.startsWith(id + ":")) peaks.delete(key);
}

const peaks = new Map<string, Promise<Float32Array[]>>();

// De omtrek uitrekenen is het zwaarste werk van de studio: miljoenen monsters
// per opname. Dat gebeurt in een eigen worker, zodat het beeld en het geluid
// er nooit op hoeven te wachten. Zonder workers (heel oude omgeving) gaat het
// hier, met hetzelfde resultaat.
const PEAK_WORKER = `self.onmessage = (e) => {
  const { id, channels, buckets } = e.data;
  const lanes = channels.map((data) => {
    const per = Math.max(1, Math.floor(data.length / buckets));
    const out = new Float32Array(buckets);
    for (let b = 0; b < buckets; b++) {
      let peak = 0;
      const end = Math.min(data.length, b * per + per);
      for (let i = b * per; i < end; i++) { const v = data[i] < 0 ? -data[i] : data[i]; if (v > peak) peak = v; }
      out[b] = peak;
    }
    return out;
  });
  self.postMessage({ id, lanes }, lanes.map((l) => l.buffer));
};`;

let worker: Worker | null | undefined;
let nextJob = 0;
const jobs = new Map<number, (lanes: Float32Array[]) => void>();

function peakWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([PEAK_WORKER], { type: "text/javascript" })));
    worker.onmessage = (e: MessageEvent<{ id: number; lanes: Float32Array[] }>) => {
      jobs.get(e.data.id)?.(e.data.lanes);
      jobs.delete(e.data.id);
    };
  } catch {
    worker = null;
  }
  return worker;
}

function peaksHere(channels: Float32Array[], buckets: number): Float32Array[] {
  return channels.map((data) => {
    const per = Math.max(1, Math.floor(data.length / buckets));
    const out = new Float32Array(buckets);
    for (let b = 0; b < buckets; b++) {
      let peak = 0;
      const end = Math.min(data.length, b * per + per);
      for (let i = b * per; i < end; i++) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
      out[b] = peak;
    }
    return out;
  });
}

/**
 * De omtrek van een opname per kanaal, samengeperst tot een vast aantal
 * stapeltjes. Eén rij voor mono, twee voor stereo, zodat je in het blokje ziet
 * wat je hebt opgenomen. Het scheelt ook de hele golf in het geheugen houden.
 */
export async function peaksFor(id: string, buckets: number): Promise<Float32Array[]> {
  const key = `${id}:${buckets}`;
  let pending = peaks.get(key);
  if (!pending) {
    pending = audioContext()
      .then((ctx) => bufferFor(ctx, id))
      .then((buffer) => {
        // Een kopie per kanaal: die mag naar de worker, het origineel blijft hier om af te spelen.
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch).slice());
        const w = peakWorker();
        if (!w) return peaksHere(channels, buckets);
        return new Promise<Float32Array[]>((resolve) => {
          const job = nextJob++;
          jobs.set(job, resolve);
          w.postMessage({ id: job, channels, buckets }, channels.map((c) => c.buffer));
        });
      });
    peaks.set(key, pending);
  }
  return pending;
}

/** Eén opname op zichzelf horen, van begin tot eind. */
/** Een take voorluisteren; met `part` alleen dat stuk (seconden in het bestand), voor een clip uit Capture. */
export async function playTake(id: string, onDone: () => void, part?: { offset: number; length: number }): Promise<CompTransport | null> {
  const ctx = await audioContext();
  const buffer = await bufferFor(ctx, id);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = onDone;
  if (part) source.start(0, Math.max(0, part.offset), Math.max(0.01, part.length));
  else source.start();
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

/** Het geluid van een take, uitgepakt, of null als het niet op deze computer staat. */
export async function decodedTake(id: string): Promise<AudioBuffer | null> {
  try {
    return await bufferFor(await audioContext(), id);
  } catch {
    return null;
  }
}

/**
 * Eén region inplannen in een geluidscontext, gewoon of offline. De region
 * klinkt op zijn plek met zijn stuk uit het bestand, zijn fades en zijn volume.
 * Begint het afspelen midden in de region, dan begint het geluid daar ook, met
 * de fade op de stand van dat moment.
 */
export function scheduleRegion(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  region: import("./regions").Region,
  o: { startAt: number; originBar: number; map: TimeMap; from: number; to: number; now: number; rate?: number },
  out: AudioNode,
): AudioBufferSourceNode | null {
  const edge = 0.004; // een paar milliseconden, tegen tikken aan de randen
  // Tape-stand: de region duurt op de tijdlijn `length / rate`, en zijn fades ook.
  // Alles hieronder rekent in seconden op de tijdlijn; `r.offset` blijft in het bestand.
  const rate = o.rate && o.rate > 0 ? o.rate : 1;
  const tape = Math.abs(rate - 1) > 1e-9;
  const r = tape ? { ...region, length: region.length / rate, fadeIn: region.fadeIn / rate, fadeOut: region.fadeOut / rate } : region;
  const into = Math.max(0, o.map.secBetween(r.start, o.from));
  const until = Math.min(r.length, o.map.secBetween(r.start, o.to));
  if (until - into <= 0.005) return null;
  // Begin en offset op hele monsters, zoals de motor (arrange.rs rondt `start * sr` af): anders
  // speelt de export een region tussen twee monsters in en klinkt hij net anders dan in de app.
  const sr0 = ctx.sampleRate;
  const onGrid = (t: number) => (tape ? t : Math.round(t * sr0) / sr0);
  const at = onGrid(o.startAt + o.map.secBetween(o.originBar, r.start)) + into;
  const offset = onGrid(r.offset) + into * rate;
  if (offset >= buffer.duration) return null;
  const dur = Math.min(until - into, (buffer.duration - offset) / rate);
  const begin = Math.max(at, o.now);
  const skip = begin - at;

  const g = ctx.createGain();
  const level = Math.pow(10, (r.gainDb ?? 0) / 20);
  // Clip gain (clipGain.ts): knikpunten in seconden van het bestand vanaf `offset`, hier op de tijdlijn.
  const line = gainKnots(region.gainLine, region.offset, region.length).map(([x, v]) => [x / rate, v] as [number, number]);
  const env = (t: number) => fadeEnv(r, t) * level * knotGainAt(line, t);
  // De fades als rechte lijnen (een gebogen fade in FADE_STEPS stukjes), vanaf waar we instappen.
  const t0 = into + skip;
  const t1 = into + dur;
  g.gain.setValueAtTime(0, begin);
  g.gain.linearRampToValueAtTime(env(t0), begin + edge);
  const points = [...fadeKnots(r), ...line.map(([x]) => x)].filter((p) => p > t0 + edge && p < t1 - edge).sort((a, b) => a - b);
  for (const p of points) g.gain.linearRampToValueAtTime(env(p), begin + (p - t0));
  g.gain.linearRampToValueAtTime(env(t1 - edge), begin + (t1 - t0) - edge);
  g.gain.linearRampToValueAtTime(0, begin + (t1 - t0));

  const src = ctx.createBufferSource();
  if (!tape) {
    src.buffer = buffer;
    src.connect(g);
    g.connect(out);
    src.start(begin, offset + skip, Math.max(0.005, dur - skip));
    return src;
  }
  // Tape-stand: zelf resamplen met dezelfde sinc als de motor, op het raster van
  // monsters van deze context. Monster F op de tijdlijn komt van plek
  // offset + (F - begin van de region) * rate in het bestand, net als in arrange.rs.
  const sr = ctx.sampleRate;
  const regionFrame = Math.round((o.startAt + o.map.secBetween(o.originBar, r.start)) * sr);
  const first = Math.round(begin * sr);
  const frames = Math.max(1, Math.ceil((t1 - t0) * sr) + 1);
  const fileSr = buffer.sampleRate;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  // Een bestand op een andere samplerate dan de context: dat telt mee in de snelheid.
  const step = (rate * fileSr) / sr;
  const p0 = region.offset * fileSr + (first - regionFrame) * step;
  const data = resample(channels, p0, step, frames);
  const res = ctx.createBuffer(data.length, frames, sr);
  data.forEach((d, c) => res.copyToChannel(d as Float32Array<ArrayBuffer>, c));
  src.buffer = res;
  src.connect(g);
  g.connect(out);
  src.start(first / sr);
  src.stop(begin + (t1 - t0));
  return src;
}

/** Regions van één spoor afspelen, van maat `from` tot maat `to`. */
export async function playRegions(
  regions: import("./regions").Region[],
  opts: { startAt: number; originBar: number; map: TimeMap; from: number; to: number; out: AudioNode; rateOf?: (r: import("./regions").Region) => number },
): Promise<CompTransport | null> {
  const ctx = await audioContext();
  const rateOf = opts.rateOf ?? (() => 1);
  const live = regions.filter((r) => r.start < opts.to && opts.map.barAfter(r.start, r.length / rateOf(r)) > opts.from);
  if (!live.length) return null;
  const decoded = await Promise.all(live.map((r) => bufferFor(ctx, r.takeId).catch(() => null)));
  const master = ctx.createGain();
  master.connect(opts.out);
  const sources: AudioBufferSourceNode[] = [];
  const now = ctx.currentTime;
  live.forEach((r, i) => {
    const buffer = decoded[i];
    if (!buffer) return;
    const src = scheduleRegion(ctx, buffer, r, { ...opts, now, rate: rateOf(r) }, master);
    if (src) sources.push(src);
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
