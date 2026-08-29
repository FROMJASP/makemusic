// Klein geluidsdeel: genoeg om te horen wat je hebt opgeschreven, niet meer.
// De snaren zijn Karplus-Strong: een ruisje door een vertraging met terugkoppeling.
// Dat klinkt als een aangeslagen snaar en kost geen enkel geluidsbestand.

import { Key, parseChord } from "./theory";
import { voicingsFor } from "./chords";

const TUNING = [40, 45, 50, 55, 59, 64];

let ctx: AudioContext | null = null;

async function audio(): Promise<AudioContext> {
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctor();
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
  return ctx;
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
}

export interface PlayOptions {
  bpm: number;
  metronome: boolean;
  countIn: boolean;
  /** Vier tellen per maat; genoeg voor waar deze app over gaat. */
  beatsPerBar?: number;
}

/**
 * Speelt een rij maten af. Elke maat wordt op de eerste tel aangeslagen en op
 * tel drie nog eens zachtjes, zodat je de harmonie hoort doorlopen.
 */
export async function playBars(
  bars: { chord: string; key: Key }[],
  opts: PlayOptions,
  onBar: (index: number | null) => void,
): Promise<Transport> {
  const c = await audio();
  const beats = opts.beatsPerBar ?? 4;
  const beat = 60 / opts.bpm;
  const master = c.createGain();
  master.gain.value = 0.9;
  master.connect(c.destination);

  const start = c.currentTime + 0.12;
  const lead = opts.countIn ? beats * beat : 0;
  const voices: Voice[] = [];

  if (opts.countIn) {
    for (let b = 0; b < beats; b++) click(c, master, start + b * beat, b === 0);
  }

  bars.forEach((bar, i) => {
    const at = start + lead + i * beats * beat;
    if (opts.metronome) {
      for (let b = 0; b < beats; b++) click(c, master, at + b * beat, b === 0);
    }
    const notes = bar.chord.trim() ? chordMidi(bar.chord, bar.key) : [];
    notes.forEach((m, s) => {
      voices.push(pluck(c, master, midiToFreq(m), at + s * 0.018, 0.5));
    });
    // Halverwege nog een zachte aanslag, anders is de maat halverwege stil.
    if (notes.length && beats >= 4) {
      notes.forEach((m, s) => {
        voices.push(pluck(c, master, midiToFreq(m), at + 2 * beat + s * 0.015, 0.28));
      });
    }
  });

  let raf = 0;
  const total = lead + bars.length * beats * beat;

  function follow() {
    const t = c.currentTime - start;
    if (t >= total) {
      onBar(null);
      return;
    }
    const into = t - lead;
    onBar(into < 0 ? -1 : Math.floor(into / (beats * beat)));
    raf = requestAnimationFrame(follow);
  }
  follow();

  return {
    stop() {
      cancelAnimationFrame(raf);
      const now = c.currentTime;
      voices.forEach((v) => v.stop(now));
      master.gain.setTargetAtTime(0, now, 0.03);
      onBar(null);
    },
  };
}
