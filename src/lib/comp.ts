// Samenstellen: uit je opnames per maat kiezen wat je houdt, en dat als één
// doorlopend stuk horen. De opnames blijven onaangeraakt op schijf; wat je
// kiest is niet meer dan een lijstje maatnummers.

import { audioContext } from "./audio";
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
    pending = fetch(`/api/takes/${id}`)
      .then((r) => r.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data));
    buffers.set(id, pending);
  }
  return pending;
}

export function forgetTake(id: string) {
  buffers.delete(id);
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
export async function playComp(
  slices: Slice[],
  onBar: (bar: number | null) => void,
  onTick?: (bar: number) => void,
): Promise<CompTransport | null> {
  if (!slices.length) return null;
  const ctx = await audioContext();

  const decoded = await Promise.all(slices.map((s) => bufferFor(ctx, s.take.id)));

  const master = ctx.createGain();
  master.gain.value = 1;
  master.connect(ctx.destination);

  const fade = 0.008;
  const start = ctx.currentTime + 0.15;
  const marks: { at: number; bar: number }[] = [];
  /** Per stuk waar het begint en hoe lang een maat er duurt, voor de playhead. */
  const spans: { at: number; until: number; from: number; perBar: number }[] = [];
  let cursor = start;
  const sources: AudioBufferSourceNode[] = [];

  slices.forEach((slice, i) => {
    const buffer = decoded[i];
    const perBar = barSeconds(slice.take);
    // Waar in het bestand deze maat begint. De verschuiving is er om een
    // opname met de hand recht te trekken als hij net te vroeg of laat viel.
    const into = (slice.from - slice.take.startBar) * perBar + slice.take.offsetMs / 1000;
    const length = (slice.to - slice.from + 1) * perBar;
    const offset = Math.max(0, into);
    const available = Math.max(0, buffer.duration - offset);
    const playFor = Math.min(length, available);

    for (let bar = slice.from; bar <= slice.to; bar++) {
      marks.push({ at: cursor + (bar - slice.from) * perBar, bar });
    }
    spans.push({ at: cursor, until: cursor + length, from: slice.from, perBar });

    if (playFor > 0.01) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, cursor);
      gain.gain.linearRampToValueAtTime(1, cursor + fade);
      gain.gain.setValueAtTime(1, cursor + playFor - fade);
      gain.gain.linearRampToValueAtTime(0, cursor + playFor);
      source.connect(gain);
      gain.connect(master);
      source.start(cursor, offset, playFor);
      sources.push(source);
    }

    // Ook als een stuk korter opgenomen bleek: de tijd loopt door, anders
    // schuift alles wat erachter komt naar voren.
    cursor += length;
  });

  const total = cursor - start;
  let raf = 0;

  function follow() {
    const now = ctx.currentTime;
    if (now - start >= total) {
      onBar(null);
      return;
    }
    let current: number | null = null;
    for (const mark of marks) if (mark.at <= now) current = mark.bar;
    onBar(current);
    const span = spans.find((s) => now >= s.at && now < s.until);
    if (span) onTick?.(span.from + (now - span.at) / span.perBar);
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
