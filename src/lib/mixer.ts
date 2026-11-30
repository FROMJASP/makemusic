// Het mengpaneel van de studio. Elk kanaal is een vaste weg in de geluidscontext:
// fader, pan, meter, en dan de master. Wat er afgespeeld wordt gaat het kanaal
// in, dus een fader verschuiven of dempen hoor je meteen, ook midden in een
// stuk. De fadercurve staat los van de browser, zodat hij na te rekenen is.

import { audioContext } from "./audio";
import { chainShape, connectChain, type Built, type Effect } from "./effects";

/** Zoals Pro Tools: bovenaan +12 dB, onderaan niets. */
export const FADER_MAX_DB = 12;

/**
 * Waar op de fader (0 onder, 1 boven) welk volume zit. Rond nul dB is hij fijn,
 * onderin grof: daar wil je alleen nog zachter, niet precies.
 */
const TAPER: [number, number][] = [
  [0, -Infinity],
  [0.05, -60],
  [0.2, -40],
  [0.4, -20],
  [0.55, -10],
  [0.7, -3],
  [0.78, 0],
  [1, FADER_MAX_DB],
];

export function faderToDb(p: number): number {
  const x = Math.max(0, Math.min(1, p));
  if (x === 0) return -Infinity;
  for (let i = 1; i < TAPER.length; i++) {
    const [x1, d1] = TAPER[i];
    if (x <= x1) {
      const [x0, d0] = TAPER[i - 1];
      if (d0 === -Infinity) return -60 - (1 - x / x1) * 40; // de laatste millimeters zakken naar -100
      return d0 + ((x - x0) / (x1 - x0)) * (d1 - d0);
    }
  }
  return FADER_MAX_DB;
}

export function dbToFader(db: number): number {
  if (!Number.isFinite(db) || db <= -100) return 0;
  const d = Math.min(FADER_MAX_DB, db);
  if (d < -60) return ((d + 100) / 40) * TAPER[1][0];
  for (let i = 2; i < TAPER.length; i++) {
    const [x1, d1] = TAPER[i];
    if (d <= d1) {
      const [x0, d0] = TAPER[i - 1];
      return x0 + ((d - d0) / (d1 - d0)) * (x1 - x0);
    }
  }
  return 1;
}

/** Een volume zoals een DAW het schrijft: +3.0, 0.0, -12.5, en -inf voor niets. */
export function formatDb(db: number): string {
  if (!Number.isFinite(db) || db <= -100) return "-inf";
  const r = Math.round(db * 10) / 10;
  return `${r > 0 ? "+" : ""}${r.toFixed(1)}`;
}

/** Pan zoals Pro Tools: <100 is helemaal links, 100> helemaal rechts. */
export function formatPan(pan: number): string {
  const v = Math.round(Math.max(-1, Math.min(1, pan)) * 100);
  return v === 0 ? "0" : v < 0 ? `<${-v}` : `${v}>`;
}

const toGain = (db: number) => (Number.isFinite(db) && db > -100 ? Math.pow(10, db / 20) : 0);

interface Channel {
  /** Waar de pan heen gaat: de master, of de ingang van een groep. */
  to?: string | null;
  input: GainNode;
  fader: GainNode;
  panner: StereoPannerNode;
  meter: AnalyserNode;
  /** De effecten in de inserts, tussen de ingang en de fader. */
  shape: string;
  built: Map<string, Built>;
}

export class Mixer {
  private channels = new Map<string, Channel>();
  /** Waar alle kanalen samenkomen, voor de inserts van de master. */
  private masterIn: GainNode;
  /** De fader van de master, na zijn inserts. */
  readonly master: GainNode;
  private masterShape = "";
  private masterBuilt = new Map<string, Built>();
  /** Links en rechts apart, voor de stereometer van de master. */
  readonly masterMeters: [AnalyserNode, AnalyserNode];

  constructor(private ctx: AudioContext) {
    this.masterIn = ctx.createGain();
    this.master = ctx.createGain();
    this.masterIn.connect(this.master);
    const split = ctx.createChannelSplitter(2);
    const l = ctx.createAnalyser();
    const r = ctx.createAnalyser();
    l.fftSize = r.fftSize = 1024;
    this.master.connect(ctx.destination);
    this.master.connect(split);
    split.connect(l, 0);
    split.connect(r, 1);
    this.masterMeters = [l, r];
  }

  private channel(id: string): Channel {
    let ch = this.channels.get(id);
    if (!ch) {
      const c = this.ctx;
      ch = { input: c.createGain(), fader: c.createGain(), panner: c.createStereoPanner(), meter: c.createAnalyser(), shape: "", built: new Map() };
      ch.meter.fftSize = 1024;
      ch.input.connect(ch.fader);
      ch.fader.connect(ch.panner);
      ch.panner.connect(ch.meter);
      ch.panner.connect(this.masterIn);
      this.channels.set(id, ch);
    }
    return ch;
  }

  /**
   * Een kanaal naar een groep sturen (de ingang van dat kanaal) of terug naar de
   * master (null). Alleen opnieuw verbinden als het echt verandert.
   */
  route(id: string, to: string | null) {
    const ch = this.channel(id);
    const cur = ch.to ?? null;
    if (cur === to) return;
    const target = to === null ? this.masterIn : this.channel(to).input;
    try {
      ch.panner.disconnect(cur === null ? this.masterIn : this.channel(cur).input);
    } catch {
      // Was niet verbonden: niets los te maken.
    }
    ch.panner.connect(target);
    ch.to = to;
  }

  /** Waar afspelen voor dit kanaal heen moet. */
  input(id: string): AudioNode {
    return this.channel(id).input;
  }

  /** De meter na de fader en de pan: wat dit kanaal bijdraagt. */
  meter(id: string): AnalyserNode | null {
    return this.channels.get(id)?.meter ?? null;
  }

  /** Fader en pan zetten. Een kort glijden, anders tikt het bij elke stap. */
  set(id: string, db: number, pan: number, invert = false) {
    const ch = this.channel(id);
    const now = this.ctx.currentTime;
    // Fase omgedraaid: de fader maal min een (een GainNode mag negatief).
    ch.fader.gain.setTargetAtTime(toGain(db) * (invert ? -1 : 1), now, 0.015);
    ch.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.015);
  }

  /**
   * De inserts van een kanaal. Zelfde effecten in dezelfde volgorde: alleen de
   * instellingen bijwerken, zodat er niets hapert. Anders de keten opnieuw.
   */
  setInserts(id: string, effects: Effect[]) {
    const ch = this.channel(id);
    const shape = chainShape(effects);
    if (shape === ch.shape) {
      for (const e of effects) ch.built.get(e.id)?.update(e);
      return;
    }
    ch.input.disconnect();
    ch.built.forEach((b) => b.output.disconnect());
    ch.built = connectChain(this.ctx, effects, ch.input, ch.fader);
    ch.shape = shape;
  }

  setMasterInserts(effects: Effect[]) {
    const shape = chainShape(effects);
    if (shape === this.masterShape) {
      for (const e of effects) this.masterBuilt.get(e.id)?.update(e);
      return;
    }
    this.masterIn.disconnect();
    this.masterBuilt.forEach((b) => b.output.disconnect());
    this.masterBuilt = connectChain(this.ctx, effects, this.masterIn, this.master);
    this.masterShape = shape;
  }

  setMaster(db: number) {
    this.master.gain.setTargetAtTime(toGain(db), this.ctx.currentTime, 0.015);
  }
}

let shared: Mixer | null = null;
let pending: Promise<Mixer> | null = null;

/** Het mengpaneel, één per geluidscontext. */
export function getMixer(): Promise<Mixer> {
  if (shared) return Promise.resolve(shared);
  pending ??= audioContext().then((ctx) => (shared = new Mixer(ctx)));
  return pending;
}

/** Het mengpaneel als het er al is, voor de meters; die maken er geen aan. */
export function mixerNow(): Mixer | null {
  return shared;
}
