// Het mengpaneel van de studio. Elk kanaal is een vaste weg in de geluidscontext:
// fader, pan, meter, en dan de master. Wat er afgespeeld wordt gaat het kanaal
// in, dus een fader verschuiven of dempen hoor je meteen, ook midden in een
// stuk. De fadercurve staat los van de browser, zodat hij na te rekenen is.

import { audioContext } from "./audio";
import { chainShape, connectChain, keyInputs, type Built, type Effect } from "./effects";
import { loadKeyComp } from "./keyComp";
import { automatedParams, holdLane, isActive, PAN, scheduleLane, targetsOf, VOLUME, type Automation, type AutoWindow } from "./automation";
import { sendKey, type Send } from "./sends";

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
  /** Na de inserts: fase (maal min een) en hoorbaar (0 als gedempt). Hier tappen de pre-fader sends. */
  pre: GainNode;
  fader: GainNode;
  /** Na de fader: de volumelijn (1 zonder automation). */
  auto: GainNode;
  panner: StereoPannerNode;
  meter: AnalyserNode;
  /** De effecten in de inserts, tussen de ingang en de fader. */
  shape: string;
  built: Map<string, Built>;
  /** De automation van dit kanaal, en de laatste stand van fader en pan. */
  lanes?: Automation;
  db: number;
  pan: number;
  invert: boolean;
  on: boolean;
  effects: Effect[];
  /** De sends: per send een versterker (niveau en lijn) en een panner naar de ingang van het doel. */
  sends: Map<string, { level: GainNode; pan: StereoPannerNode; send: Send }>;
  sendShape: string;
  /** Sidechains in de inserts: welke tap van welk spoor in welke sleutel-ingang gaat. */
  keyLinks: { tap: AudioNode; node: AudioNode }[];
}

export class Mixer {
  private channels = new Map<string, Channel>();
  /** Waar alle kanalen samenkomen, voor de inserts van de master. */
  private masterIn: GainNode;
  /** De fader van de master, na zijn inserts. */
  readonly master: GainNode;
  private masterShape = "";
  private masterBuilt = new Map<string, Built>();
  /** Na de masterfader: de volumelijn van de master. */
  private masterAuto: GainNode;
  private masterDb = 0;
  private masterEffects: Effect[] = [];
  private masterLanes?: Automation;
  /**
   * Wat er nu speelt (en de volgende ronde van een lus, al ingepland): daarin
   * volgt alles zijn automation. Leeg: stilstand, de waarden op `holdAt`.
   */
  private windows: AutoWindow[] = [];
  private holdAt = 0;
  /** Links en rechts apart, voor de stereometer van de master. */
  readonly masterMeters: [AnalyserNode, AnalyserNode];

  constructor(private ctx: AudioContext) {
    this.masterIn = ctx.createGain();
    this.master = ctx.createGain();
    this.masterAuto = ctx.createGain();
    this.masterIn.connect(this.master);
    const split = ctx.createChannelSplitter(2);
    const l = ctx.createAnalyser();
    const r = ctx.createAnalyser();
    l.fftSize = r.fftSize = 1024;
    this.master.connect(this.masterAuto);
    this.masterAuto.connect(ctx.destination);
    this.masterAuto.connect(split);
    split.connect(l, 0);
    split.connect(r, 1);
    this.masterMeters = [l, r];
  }

  private channel(id: string): Channel {
    let ch = this.channels.get(id);
    if (!ch) {
      const c = this.ctx;
      ch = { input: c.createGain(), pre: c.createGain(), fader: c.createGain(), auto: c.createGain(), panner: c.createStereoPanner(), meter: c.createAnalyser(), shape: "", built: new Map(), db: 0, pan: 0, invert: false, on: true, effects: [], sends: new Map(), sendShape: "", keyLinks: [] };
      ch.meter.fftSize = 1024;
      ch.input.connect(ch.pre);
      ch.pre.connect(ch.fader);
      ch.fader.connect(ch.auto);
      ch.auto.connect(ch.panner);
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

  /**
   * Fader en pan zetten. Een kort glijden, anders tikt het bij elke stap. `on`
   * uit (gedempt of solo elders) zet het hele kanaal stil, ook de pre-fader sends.
   */
  set(id: string, db: number, pan: number, invert = false, on = true) {
    const ch = this.channel(id);
    Object.assign(ch, { db, pan, invert, on });
    const now = this.ctx.currentTime;
    // Met een volumelijn is de fader alleen nog aan/uit; de lijn doet het volume.
    const vol = isActive(ch.lanes?.[VOLUME]);
    const level = vol ? (db <= -100 ? 0 : 1) : toGain(db);
    // Fase omgedraaid: maal min een vóór de fader (een GainNode mag negatief).
    ch.pre.gain.setTargetAtTime(on ? (invert ? -1 : 1) : 0, now, 0.015);
    ch.fader.gain.setTargetAtTime(level, now, 0.015);
    if (!isActive(ch.lanes?.[PAN])) ch.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.015);
  }

  /**
   * De inserts van een kanaal. Zelfde effecten in dezelfde volgorde: alleen de
   * instellingen bijwerken, zodat er niets hapert. Anders de keten opnieuw.
   */
  setInserts(id: string, effects: Effect[]) {
    const ch = this.channel(id);
    ch.effects = effects;
    const shape = chainShape(effects);
    if (shape === ch.shape) {
      for (const e of effects) ch.built.get(e.id)?.update(e, automatedParams(ch.lanes, e.id));
      return;
    }
    ch.input.disconnect();
    ch.built.forEach((b) => b.output.disconnect());
    for (const k of ch.keyLinks) {
      try {
        k.tap.disconnect(k.node);
      } catch {
        // Was al los.
      }
    }
    ch.built = connectChain(this.ctx, effects, ch.input, ch.pre);
    ch.shape = shape;
    // Sidechains: de tap van het sleutelspoor (pre: na inserts en fase, anders na de
    // volumelijn) in de tweede ingang van de compressor.
    ch.keyLinks = keyInputs(effects, ch.built).map((k) => {
      const src = this.channel(k.from);
      const tap = k.pre ? src.pre : src.auto;
      tap.connect(k.node, 0, 1);
      return { tap, node: k.node };
    });
    // Nieuwe knopen: de automation opnieuw inplannen.
    if (ch.lanes) this.applyLanes(this.nodesOf(id), ch.lanes);
  }

  /**
   * De sends van een kanaal (alleen die klinken, zie `liveSends`). Zelfde sends naar
   * dezelfde doelen: alleen niveau en pan bijwerken. Anders opnieuw verbinden.
   * Pre fader tapt na de inserts en de fase, post fader na de volumelijn.
   */
  setSends(id: string, sends: Send[]) {
    const ch = this.channel(id);
    const shape = sends.map((x) => `${x.id}:${x.to}:${x.pre ? 1 : 0}`).join("|");
    const now = this.ctx.currentTime;
    if (shape !== ch.sendShape) {
      for (const x of ch.sends.values()) {
        x.level.disconnect();
        x.pan.disconnect();
        try {
          (x.send.pre ? ch.pre : ch.auto).disconnect(x.level);
        } catch {
          // Was al los.
        }
      }
      ch.sends = new Map();
      for (const x of sends) {
        const level = this.ctx.createGain();
        const pan = this.ctx.createStereoPanner();
        (x.pre ? ch.pre : ch.auto).connect(level);
        level.connect(pan);
        pan.connect(this.channel(x.to).input);
        ch.sends.set(x.id, { level, pan, send: x });
      }
      ch.sendShape = shape;
      for (const x of ch.sends.values()) {
        const lane = ch.lanes?.[sendKey(x.send.id)];
        if (isActive(lane)) this.applyLanes(this.nodesOf(id), { [sendKey(x.send.id)]: lane });
      }
    }
    for (const x of sends) {
      const n = ch.sends.get(x.id);
      if (!n) continue;
      n.send = x;
      if (!isActive(ch.lanes?.[sendKey(x.id)])) n.level.gain.setTargetAtTime(toGain(x.db ?? 0), now, 0.015);
      n.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, x.pan ?? 0)), now, 0.015);
    }
  }

  setMasterInserts(effects: Effect[]) {
    this.masterEffects = effects;
    const shape = chainShape(effects);
    if (shape === this.masterShape) {
      for (const e of effects) this.masterBuilt.get(e.id)?.update(e, automatedParams(this.masterLanes, e.id));
      return;
    }
    this.masterIn.disconnect();
    this.masterBuilt.forEach((b) => b.output.disconnect());
    this.masterBuilt = connectChain(this.ctx, effects, this.masterIn, this.master);
    this.masterShape = shape;
    if (this.masterLanes) this.applyLanes(this.nodesOf("__master"), this.masterLanes);
  }

  setMaster(db: number) {
    this.masterDb = db;
    const vol = isActive(this.masterLanes?.[VOLUME]);
    this.master.gain.setTargetAtTime(vol ? 1 : toGain(db), this.ctx.currentTime, 0.015);
  }

  // ------------------------------------------------------------ automation

  private nodesOf(id: string) {
    if (id === "__master") return { gain: this.masterAuto.gain, pan: null, built: this.masterBuilt };
    const ch = this.channel(id);
    return { gain: ch.auto.gain, pan: ch.panner.pan, built: ch.built, sends: new Map([...ch.sends].map(([k, v]) => [k, v.level.gain])) };
  }

  /** De lijnen inplannen in wat er speelt, of vastzetten op de stilstand. */
  private applyLanes(nodes: ReturnType<Mixer["nodesOf"]>, lanes: Automation) {
    for (const [key, points] of Object.entries(lanes)) {
      if (!isActive(points)) continue;
      const targets = targetsOf(nodes, key);
      if (!this.windows.length) {
        holdLane(targets, points, this.holdAt, this.ctx.currentTime);
        continue;
      }
      this.windows.forEach((w, i) => scheduleLane(targets, points, w, i === 0));
    }
  }

  /** Terug naar de waarde zonder automation (een lijn is weg of leeg). */
  private release(id: string, before: Automation | undefined, now: Automation | undefined) {
    const nodes = this.nodesOf(id);
    for (const [key, points] of Object.entries(before ?? {})) {
      if (!isActive(points) || isActive(now?.[key])) continue;
      for (const t of targetsOf(nodes, key)) t.param.cancelScheduledValues(0);
      if (key === VOLUME) nodes.gain.setTargetAtTime(1, this.ctx.currentTime, 0.015);
      const snd = key.startsWith("send:") ? this.channels.get(id)?.sends.get(key.slice(5)) : null;
      if (snd) snd.level.gain.setTargetAtTime(toGain(snd.send.db ?? 0), this.ctx.currentTime, 0.015);
    }
  }

  /**
   * De automation van een kanaal (of `__master`). Alleen opnieuw als het echt
   * verandert; tijdens het spelen meteen in wat er klinkt.
   */
  setAutomation(id: string, lanes: Automation | undefined) {
    const isMaster = id === "__master";
    const before = isMaster ? this.masterLanes : this.channels.get(id)?.lanes;
    if (JSON.stringify(before ?? null) === JSON.stringify(lanes ?? null)) return;
    if (isMaster) this.masterLanes = lanes;
    else this.channel(id).lanes = lanes;
    this.release(id, before, lanes);
    // Fader, pan en effecten opnieuw: wat nu een lijn heeft laat de lijn het werk doen.
    if (isMaster) {
      this.setMaster(this.masterDb);
      this.setMasterInserts(this.masterEffects);
    } else {
      const ch = this.channel(id);
      this.set(id, ch.db, ch.pan, ch.invert, ch.on);
      for (const e of ch.effects) ch.built.get(e.id)?.update(e, automatedParams(lanes, e.id));
    }
    if (lanes) this.applyLanes(this.nodesOf(id), lanes);
  }

  private everyLane(fn: (id: string, lanes: Automation) => void) {
    for (const [id, ch] of this.channels) if (ch.lanes) fn(id, ch.lanes);
    if (this.masterLanes) fn("__master", this.masterLanes);
  }

  /**
   * Afspelen begint (of een volgende ronde van een lus): alle lijnen in dit
   * stuk van de tijdbalk. `fresh` bij een nieuwe start, niet bij een ronde erbij.
   */
  play(w: AutoWindow, fresh: boolean) {
    this.windows = fresh ? [w] : [...this.windows.slice(-1), w];
    this.everyLane((id, lanes) => {
      const nodes = this.nodesOf(id);
      for (const [key, points] of Object.entries(lanes)) {
        if (isActive(points)) scheduleLane(targetsOf(nodes, key), points, w, fresh);
      }
    });
  }

  /** Gestopt: elke lijn op zijn waarde bij `bar` (de cursor). */
  hold(bar: number) {
    this.windows = [];
    this.holdAt = bar;
    this.everyLane((id, lanes) => this.applyLanes(this.nodesOf(id), lanes));
  }

  /** Of er nu iets speelt volgens de automation. */
  get automating() {
    return this.windows.length > 0;
  }
}

let shared: Mixer | null = null;
let pending: Promise<Mixer> | null = null;

/** Het mengpaneel, één per geluidscontext. */
export function getMixer(): Promise<Mixer> {
  if (shared) return Promise.resolve(shared);
  // De compressor met sidechain (een worklet) eerst in de context, dan kan elke keten hem gebruiken.
  pending ??= audioContext().then(async (ctx) => {
    await loadKeyComp(ctx);
    return (shared = new Mixer(ctx));
  });
  return pending;
}

/** Het mengpaneel als het er al is, voor de meters; die maken er geen aan. */
export function mixerNow(): Mixer | null {
  return shared;
}
