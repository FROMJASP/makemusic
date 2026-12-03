// Klein geluidsdeel: genoeg om te horen wat je hebt opgeschreven, niet meer.
// De snaren zijn Karplus-Strong: een ruisje door een vertraging met terugkoppeling.
// Dat klinkt als een aangeslagen snaar en kost geen enkel geluidsbestand.

import { constantMap, type TimeMap } from "./tempoMap";
import { Key, parseChord } from "./theory";
import { voicingsFor } from "./chords";
import { renderPluck } from "./pluckSynth";

const TUNING = [40, 45, 50, 55, 59, 64];

let ctx: AudioContext | null = null;
/** De uitgang die je bij Instellingen koos; leeg is de systeemstandaard. */
let sink = "";

/**
 * Waar het geluid naartoe gaat. Eén plek voor alles wat klinkt, anders komt je
 * klik uit je laptop terwijl je jezelf in je koptelefoon hoort.
 */
export async function setOutput(deviceId: string) {
  sink = deviceId;
  if (!ctx || !("setSinkId" in ctx)) return;
  try {
    await (ctx as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(deviceId);
  } catch {
    // uitgang niet beschikbaar; dan blijft de standaard staan
  }
}

async function audio(): Promise<AudioContext> {
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    // Om de kleinste buffer vragen die de browser wil geven. Dat scheelt bij
    // meeluisteren: elke buffer die hij vooruit werkt hoor je als vertraging.
    ctx = new Ctor({ latencyHint: "interactive" });
  }
  // Browsers houden het geluid tegen tot de gebruiker iets doet. Wachten tot de
  // context echt loopt, anders staat de klok stil en wordt alles op tijdstip nul
  // ingepland: je hoort niets en de maatwijzer beweegt niet.
  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      // niets te doen; hieronder plannen we alsnog in
    }
  }
  if (sink) await setOutput(sink);
  return ctx;
}

/** Dezelfde context voor alles wat klinkt; een browser geeft er maar een paar. */
export function audioContext(): Promise<AudioContext> {
  return audio();
}

/**
 * Hoeveel tijd er zit tussen wat je speelt en wat je hoort, in milliseconden.
 * Dit is wat de browser zelf zegt: de buffer waarmee hij rekent plus de weg
 * naar je uitgang. Het zegt niets over wat je kaart er nog bovenop doet.
 */
export function outputDelayMs(): number | null {
  if (!ctx) return null;
  const base = ctx.baseLatency ?? 0;
  const out = (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0;
  return Math.round((base + out) * 1000);
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface Voice {
  stop(when: number): void;
}

/**
 * Eén aangeslagen snaar. De klank wordt in JavaScript uitgerekend (zie
 * pluckSynth.ts): een DelayNode-lus kan niet korter dan 128 monsters en liet
 * alles boven zo'n 375 Hz te laag klinken.
 */
function pluck(c: BaseAudioContext, out: AudioNode, freq: number, at: number, level: number): Voice {
  const data = renderPluck(freq, c.sampleRate);
  const buffer = c.createBuffer(1, data.length, c.sampleRate);
  buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  const src = c.createBufferSource();
  src.buffer = buffer;

  const body = c.createBiquadFilter();
  body.type = "peaking";
  body.frequency.value = 220;
  body.gain.value = 4;

  const amp = c.createGain();
  amp.gain.setValueAtTime(level * 0.5, at);

  src.connect(body);
  body.connect(amp);
  amp.connect(out);
  src.start(at);

  return {
    stop(when: number) {
      amp.gain.cancelScheduledValues(when);
      amp.gain.setTargetAtTime(0, when, 0.05);
      try {
        src.stop(when + 0.4);
      } catch {
        // al gestopt
      }
    },
  };
}

/**
 * Een referentietoon om op te stemmen. "pluck" is een aangeslagen snaar,
 * "hold" een aangehouden toon met een paar boventonen: daarbij hoor je het
 * zweven als je snaar er net naast zit, en dat zweven stopt als hij goed staat.
 * Beide staan exact op de gevraagde frequentie.
 */
export async function playReference(freq: number, mode: "pluck" | "hold"): Promise<() => void> {
  const c = await audio();
  const out = c.createGain();
  out.gain.value = 0.9;
  out.connect(c.destination);
  const now = c.currentTime + 0.02;

  if (mode === "pluck") {
    const v = pluck(c, out, freq, now, 1);
    return () => v.stop(c.currentTime);
  }

  const osc = c.createOscillator();
  const real = new Float32Array([0, 1, 0.45, 0.25, 0.12, 0.06]);
  osc.setPeriodicWave(c.createPeriodicWave(real, new Float32Array(real.length)));
  osc.frequency.value = freq;
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.exponentialRampToValueAtTime(0.18, now + 0.08);
  osc.connect(env);
  env.connect(out);
  osc.start(now);
  return () => {
    const t = c.currentTime;
    env.gain.cancelScheduledValues(t);
    env.gain.setTargetAtTime(0.0001, t, 0.06);
    osc.stop(t + 0.4);
  };
}

/** Losse noten na elkaar of tegelijk, voor de oefenschermen. */
export async function playMidi(notes: number[], opts: { strum?: number; level?: number } = {}) {
  const c = await audio();
  const out = c.createGain();
  out.gain.value = opts.level ?? 0.8;
  out.connect(c.destination);
  const now = c.currentTime + 0.02;
  notes.forEach((m, i) => pluck(c, out, midiToFreq(m), now + i * (opts.strum ?? 0.03), 0.7));
}

function click(c: BaseAudioContext, out: AudioNode, at: number, accent: boolean) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "square";
  osc.frequency.value = accent ? 1600 : 1050;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(accent ? 0.16 : 0.09, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
  osc.connect(gain);
  gain.connect(out);
  osc.start(at);
  osc.stop(at + 0.06);
}

/**
 * Eén maat begeleiding: de klik op elke tel en het akkoord, op de eerste tel en
 * halverwege nog eens zachtjes. Gedeeld door het afspelen en het exporteren,
 * zodat een export precies klinkt als wat je hoorde.
 */
export function guideBar(
  c: BaseAudioContext,
  bar: { chord: string; key: Key },
  at: number,
  o: {
    beats: number; beat: number; metronome: boolean; chords: boolean; accent: boolean; chordsOut: AudioNode; clickOut: AudioNode;
    /** Begin je midden in de maat, dan klinkt niets van voor dit moment; het akkoord valt dan hier in. */
    after?: number;
    /** De tellen zelf (tempo- of maatsoortwisseling): dan gelden `beats` en `beat` niet voor de klik. */
    times?: number[];
  },
): Voice[] {
  const after = o.after ?? -Infinity;
  const times = o.times ?? Array.from({ length: o.beats }, (_, b) => at + b * o.beat);
  if (o.metronome) {
    times.forEach((t, b) => {
      if (t >= after - 0.001) click(c, o.clickOut, t, o.accent && b === 0);
    });
  }
  if (!o.chords) return [];
  const notes = bar.chord.trim() ? chordMidi(bar.chord, bar.key) : [];
  const voices: Voice[] = [];
  const half = o.times ? (o.times[2] ?? Infinity) : at + 2 * o.beat;
  if (at >= after - 0.001) notes.forEach((m, s) => voices.push(pluck(c, o.chordsOut, midiToFreq(m), at + s * 0.018, 0.5)));
  else if (notes.length && after < at + o.beats * o.beat - 0.05 && !(o.beats >= 4 && Math.abs(after - half) < 0.02)) {
    // Midden in de maat begonnen: het akkoord zacht inzetten waar je instapt.
    notes.forEach((m, s) => voices.push(pluck(c, o.chordsOut, midiToFreq(m), after + s * 0.015, 0.35)));
  }
  // Halverwege nog een zachte aanslag, anders is de maat halverwege stil.
  if (notes.length && o.beats >= 4 && half >= after - 0.001) {
    notes.forEach((m, s) => voices.push(pluck(c, o.chordsOut, midiToFreq(m), half + s * 0.015, 0.28)));
  }
  return voices;
}

/** De klinkende noten van het eerste bruikbare voicing van een akkoord. */
export function chordMidi(symbol: string, key: Key): number[] {
  const chord = parseChord(symbol);
  if (!chord) return [];
  const voicing = voicingsFor(chord, key)[0];
  if (!voicing) return [];
  return voicing.frets
    .map((f, i) => (f === null ? null : TUNING[i] + f))
    .filter((m): m is number => m !== null);
}

export interface Transport {
  stop(): void;
  /** Wanneer maat nul klinkt, in de tijd van de geluidscontext. */
  startsAt: number;
  /** Hoe lang één maat duurt (de eerste maat van de rij). */
  barDur: number;
  /** Hoe lang één ronde van de rij duurt, in seconden. */
  lapLen: number;
  /** De klik aan of uit zetten terwijl hij loopt. */
  setMetronome(on: boolean): void;
}

export interface PlayOptions {
  bpm: number;
  /** De tempokaart van het stuk; zonder: overal `bpm` in 4/4. */
  map?: TimeMap;
  /** Welke maat van het stuk de eerste van de rij is (voor de kaart). */
  firstBar?: number;
  metronome: boolean;
  countIn: boolean;
  /** Vier tellen per maat; genoeg voor waar deze app over gaat. */
  beatsPerBar?: number;
  /**
   * Blijven herhalen. `times: null` is eindeloos, tot je stopt. Weglaten
   * betekent: één keer van voor naar achter en dan klaar.
   */
  loop?: { times: number | null } | null;
  /** De akkoorden zelf uit laten; dan hoor je alleen de klik en jezelf. */
  chords?: boolean;
  /** Hoeveel maten aftellen als countIn aan staat. Standaard één. */
  countInBars?: number;
  /** De eerste tel van elke maat hoger klikken. Standaard aan. */
  accent?: boolean;
  /** Kanalen van het mengpaneel voor de klik en de akkoorden; anders rechtstreeks naar de uitgang. */
  outs?: { click?: AudioNode; chords?: AudioNode };
  /** Hoe ver in de eerste maat je begint, als deel van een maat (0 tot 1). Niet samen met een lus. */
  offset?: number;
}

export interface PlayEvents {
  /** Welke maat klinkt er, geteld binnen de rij die je meegaf. */
  onBar(index: number | null): void;
  /** Het begin van een ronde. Nul is de eerste keer, en die telt ook mee. */
  onLap?(lap: number): void;
  /**
   * De doorlopende plek in maten, elk beeld opnieuw. Negatief tijdens het
   * aftellen. Hier hangt de playhead aan, dus dit gaat buiten React om.
   */
  onTick?(bars: number): void;
}

interface Scheduled {
  voice: Voice;
  /** Wanneer deze noot uitgeklonken is, zodat we hem kunnen vergeten. */
  until: number;
}

/**
 * Speelt een rij maten af. Elke maat wordt op de eerste tel aangeslagen en op
 * tel drie nog eens zachtjes, zodat je de harmonie hoort doorlopen.
 *
 * Het inplannen gebeurt in stukjes vooruit in plaats van in één keer: anders
 * kan een lus niet eindeloos doorlopen en groeit het geheugen mee met de tijd.
 */
export async function playBars(
  bars: { chord: string; key: Key }[],
  opts: PlayOptions,
  events: PlayEvents,
): Promise<Transport> {
  const c = await audio();
  const map = opts.map ?? constantMap(opts.bpm);
  const first = opts.firstBar ?? 0;
  const n = bars.length;
  // Aftellen en de eerste maat in het tempo en de maatsoort van waar je begint.
  const beats = opts.map ? map.meterAt(first).num : (opts.beatsPerBar ?? 4);
  const barDur = map.barSeconds(first);
  const beat = barDur / beats;
  const lapLen = map.secBetween(first, first + n);
  /** Waar maat `i` van de rij begint, in seconden vanaf het begin van zijn ronde. */
  const inLap = (i: number) => map.secBetween(first, first + i);
  const master = c.createGain();
  master.gain.value = 0.9;
  master.connect(opts.outs?.chords ?? c.destination);
  // De klik een eigen weg, zodat hij in het mengpaneel een eigen fader heeft.
  const clicks = c.createGain();
  clicks.gain.value = 0.9;
  clicks.connect(opts.outs?.click ?? c.destination);
  // De klik van de maten zelf heeft een eigen schakelaar, zodat Click ook tijdens
  // het afspelen aan en uit kan. Hij wordt altijd ingepland, uit is volume nul.
  const metro = c.createGain();
  metro.gain.value = opts.metronome ? 1 : 0;
  metro.connect(clicks);

  const start = c.currentTime + 0.12;
  const leadBars = opts.countIn ? Math.max(1, Math.round(opts.countInBars ?? 1)) : 0;
  const lead = leadBars * beats * beat;
  const accent = opts.accent ?? true;
  const laps = opts.loop ? opts.loop.times : 1;
  const totalBars = laps === null ? Infinity : n * laps;
  const withChords = opts.chords ?? true;
  const off = opts.loop ? 0 : Math.max(0, Math.min(0.999, opts.offset ?? 0));
  /** Maat nul begint hier; bij een begin midden in de maat ligt dat al achter ons. */
  const zero = start + lead - inLap(off);
  const firstSound = start + lead;

  let live: Scheduled[] = [];
  const timers: number[] = [];
  let stopped = false;

  if (opts.countIn) {
    for (let b = 0; b < beats * leadBars; b++) click(c, clicks, start + b * beat, accent && b % beats === 0);
  }

  function scheduleBar(bar: { chord: string; key: Key }, at: number, i: number) {
    const song = first + i;
    const len = map.barSeconds(song);
    const times = map.changes ? map.beatsIn(song).map((b) => at + map.secBetween(song, b)) : undefined;
    for (const voice of guideBar(c, bar, at, { beats: 4, beat: len / 4, times, metronome: true, chords: withChords, accent, chordsOut: master, clickOut: metro, after: firstSound })) {
      live.push({ voice, until: at + len + 1 });
    }
  }

  // Elke ronde meldt zich op het moment dat hij hoorbaar begint, niet op het
  // moment dat hij ingepland wordt. Daar hangt het opnemen per ronde aan.
  function announceLap(lap: number, at: number) {
    if (!events.onLap) return;
    const delay = Math.max(0, (at - c.currentTime) * 1000);
    timers.push(
      window.setTimeout(() => {
        if (!stopped) events.onLap!(lap);
      }, delay),
    );
  }

  let next = 0;
  function scheduleAhead() {
    if (stopped) return;
    const horizon = c.currentTime + 1.2;
    while (next < totalBars) {
      const at = zero + Math.floor(next / n) * lapLen + inLap(next % n);
      if (at > horizon) break;
      if (next % n === 0) announceLap(next / n, at);
      scheduleBar(bars[next % n], at, next % n);
      next++;
    }
    live = live.filter((v) => v.until > c.currentTime);
  }

  const pump = window.setInterval(scheduleAhead, 200);
  scheduleAhead();

  let raf = 0;

  function cleanup() {
    stopped = true;
    cancelAnimationFrame(raf);
    window.clearInterval(pump);
    timers.forEach((id) => window.clearTimeout(id));
  }

  function follow() {
    const into = c.currentTime < firstSound ? c.currentTime - firstSound : c.currentTime - zero;
    // In maten van de rij: rondes heel, binnen een ronde via de kaart.
    let pos = into / barDur;
    if (into >= 0) {
      const lap = Math.floor(into / lapLen);
      pos = lap * n + (map.barAfter(first, into - lap * lapLen) - first);
    }
    events.onTick?.(pos);
    if (into >= 0) {
      const abs = Math.floor(pos + 1e-9);
      if (abs >= totalBars) {
        cleanup();
        events.onBar(null);
        return;
      }
      events.onBar(abs % bars.length);
    } else {
      events.onBar(-1);
    }
    raf = requestAnimationFrame(follow);
  }
  follow();

  return {
    startsAt: zero,
    barDur,
    lapLen,
    setMetronome(on: boolean) {
      metro.gain.setTargetAtTime(on ? 1 : 0, c.currentTime, 0.01);
    },
    stop() {
      cleanup();
      const now = c.currentTime;
      live.forEach((v) => v.voice.stop(now));
      live = [];
      master.gain.setTargetAtTime(0, now, 0.03);
      clicks.gain.setTargetAtTime(0, now, 0.03);
      events.onBar(null);
    },
  };
}
