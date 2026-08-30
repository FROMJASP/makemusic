// Klein geluidsdeel: genoeg om te horen wat je hebt opgeschreven, niet meer.
// De snaren zijn Karplus-Strong: een ruisje door een vertraging met terugkoppeling.
// Dat klinkt als een aangeslagen snaar en kost geen enkel geluidsbestand.

import { Key, parseChord } from "./theory";
import { voicingsFor } from "./chords";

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

function noiseBuffer(c: AudioContext, seconds = 0.03): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

interface Voice {
  stop(when: number): void;
}

/** Eén aangeslagen snaar. */
function pluck(c: AudioContext, out: GainNode, freq: number, at: number, level: number): Voice {
  const burst = c.createBufferSource();
  burst.buffer = noiseBuffer(c);

  const delay = c.createDelay(0.05);
  delay.delayTime.value = 1 / freq;

  const feedback = c.createGain();
  // Hoge snaren sterven sneller uit, net als op een echte gitaar.
  feedback.gain.value = freq > 400 ? 0.955 : 0.975;

  const damp = c.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = Math.min(5200, freq * 9);

  const body = c.createBiquadFilter();
  body.type = "peaking";
  body.frequency.value = 220;
  body.gain.value = 4;

  const amp = c.createGain();
  amp.gain.setValueAtTime(level, at);

  burst.connect(delay);
  delay.connect(damp);
  damp.connect(feedback);
  feedback.connect(delay);
  delay.connect(body);
  body.connect(amp);
  amp.connect(out);

  burst.start(at);
  burst.stop(at + 0.03);

  return {
    stop(when: number) {
      amp.gain.cancelScheduledValues(when);
      amp.gain.setTargetAtTime(0, when, 0.05);
      try {
        burst.stop(when);
      } catch {
        // al gestopt
      }
    },
  };
}

function click(c: AudioContext, out: GainNode, at: number, accent: boolean) {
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
  /** Hoe lang één maat duurt. */
  barDur: number;
}

export interface PlayOptions {
  bpm: number;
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
  const beats = opts.beatsPerBar ?? 4;
  const beat = 60 / opts.bpm;
  const barDur = beats * beat;
  const master = c.createGain();
  master.gain.value = 0.9;
  master.connect(c.destination);

  const start = c.currentTime + 0.12;
  const lead = opts.countIn ? beats * beat : 0;
  const laps = opts.loop ? opts.loop.times : 1;
  const totalBars = laps === null ? Infinity : bars.length * laps;
  const withChords = opts.chords ?? true;

  let live: Scheduled[] = [];
  const timers: number[] = [];
  let stopped = false;

  if (opts.countIn) {
    for (let b = 0; b < beats; b++) click(c, master, start + b * beat, b === 0);
  }

  function scheduleBar(bar: { chord: string; key: Key }, at: number) {
    if (opts.metronome) {
      for (let b = 0; b < beats; b++) click(c, master, at + b * beat, b === 0);
    }
    if (!withChords) return;
    const notes = bar.chord.trim() ? chordMidi(bar.chord, bar.key) : [];
    notes.forEach((m, s) => {
      live.push({
        voice: pluck(c, master, midiToFreq(m), at + s * 0.018, 0.5),
        until: at + barDur + 1,
      });
    });
    // Halverwege nog een zachte aanslag, anders is de maat halverwege stil.
    if (notes.length && beats >= 4) {
      notes.forEach((m, s) => {
        live.push({
          voice: pluck(c, master, midiToFreq(m), at + 2 * beat + s * 0.015, 0.28),
          until: at + barDur + 1,
        });
      });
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
      const at = start + lead + next * barDur;
      if (at > horizon) break;
      if (next % bars.length === 0) announceLap(next / bars.length, at);
      scheduleBar(bars[next % bars.length], at);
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
    const into = c.currentTime - start - lead;
    events.onTick?.(into / barDur);
    if (into >= 0) {
      const abs = Math.floor(into / barDur);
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
    startsAt: start + lead,
    barDur,
    stop() {
      cleanup();
      const now = c.currentTime;
      live.forEach((v) => v.voice.stop(now));
      live = [];
      master.gain.setTargetAtTime(0, now, 0.03);
      events.onBar(null);
    },
  };
}
