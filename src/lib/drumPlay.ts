// Drums laten klinken, in een gewone of een offline geluidscontext. Gedeeld door
// het afspelen in de studio en het exporteren, zodat ze hetzelfde klinken.

import type { TimeMap } from "./tempoMap";
import { renderDrum, type DrumSound } from "./drumSynth";
import { hitsInRange, noteHits, type DrumClip, type DrumKit, type Pad } from "./drums";
import type { MidiClip } from "./midi";

const buffers = new WeakMap<BaseAudioContext, Map<DrumSound, AudioBuffer>>();
/** Het geluid van sample-pads per take (een AudioBuffer hoort niet bij één context, dus gedeeld). */
const samples = new Map<string, AudioBuffer>();

/** De samples van de pads van een kit klaarzetten (vóór `scheduleDrums`; die is niet async). */
export async function loadKitSamples(kit: DrumKit, decode: (take: string) => Promise<AudioBuffer | null>): Promise<void> {
  await Promise.all(
    kit.pads
      .filter((p) => p.sample && !samples.has(p.sample.take))
      .map(async (p) => {
        const b = await decode(p.sample!.take).catch(() => null);
        if (b) samples.set(p.sample!.take, b);
      }),
  );
}

/** Het geluid van een pad: zijn sample als die er is (en geladen), anders de gerekende klank. */
function padBuffer(ctx: BaseAudioContext, pad: Pad): AudioBuffer {
  return (pad.sample && samples.get(pad.sample.take)) || bufferFor(ctx, pad.sound);
}

/** Een slag laten uitsterven (`decay` ms) op de gain `v`, met de aanslag `vel`. Geeft het eind (of null: de hele klank). */
function applyDecay(v: GainNode, pad: Pad, vel: number, at: number): number | null {
  const d = pad.decay;
  if (!d || d <= 0) return null;
  v.gain.setValueAtTime(vel, at);
  v.gain.linearRampToValueAtTime(0, at + d / 1000);
  return at + d / 1000;
}

/**
 * Het niveau van het hele drumstel. Kick, snare en hi-hat vallen vaak op
 * dezelfde tel; op vol niveau tellen ze op tot boven nul en vervormt het. Zo
 * blijft een volle groove op accenten onder de -3 dB.
 */
export const KIT_LEVEL = 0.5;

function bufferFor(ctx: BaseAudioContext, sound: DrumSound): AudioBuffer {
  let map = buffers.get(ctx);
  if (!map) buffers.set(ctx, (map = new Map()));
  let b = map.get(sound);
  if (!b) {
    const data = renderDrum(sound, ctx.sampleRate);
    b = ctx.createBuffer(1, data.length, ctx.sampleRate);
    b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    map.set(sound, b);
  }
  return b;
}

/** Eén pad los, om te horen hoe hij klinkt. */
export function auditionPad(ctx: BaseAudioContext, kit: DrumKit, padId: string, out: AudioNode, at: number) {
  const pad = kit.pads.find((p) => p.id === padId);
  if (!pad) return;
  const src = ctx.createBufferSource();
  src.buffer = padBuffer(ctx, pad);
  src.playbackRate.value = Math.pow(2, (pad.tune ?? 0) / 12);
  const g = ctx.createGain();
  g.gain.value = Math.pow(10, (pad.volumeDb ?? 0) / 20) * KIT_LEVEL;
  const v = ctx.createGain();
  const end = applyDecay(v, pad, 1, at);
  src.connect(v);
  v.connect(g);
  g.connect(out);
  src.start(at);
  if (end !== null) src.stop(end + 0.001);
}

/**
 * De slagen van een drumspoor tussen maat `from` en `to` inplannen. Elke pad
 * heeft zijn eigen volume, pan en stemming; een gesloten hi-hat kapt een open
 * hi-hat af, zoals bij een echt drumstel. Een pad met een choke-groep kapt de
 * vorige slag van zijn groep af (in 5 ms); een pad met een sample speelt die
 * (eerst `loadKitSamples`), met `decay` sterft hij in die tijd uit.
 */
export function scheduleDrums(
  ctx: BaseAudioContext,
  kit: DrumKit,
  clips: DrumClip[],
  o: { startAt: number; originBar: number; from: number; to: number; map: TimeMap; now: number; notes?: MidiClip[] },
  out: AudioNode,
): AudioBufferSourceNode[] {
  const chains = new Map<string, AudioNode>();
  for (const pad of kit.pads) {
    if (pad.mute) continue;
    const g = ctx.createGain();
    g.gain.value = Math.pow(10, (pad.volumeDb ?? 0) / 20) * KIT_LEVEL;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pad.pan ?? 0));
    g.connect(p);
    p.connect(out);
    chains.set(pad.id, g);
  }
  const sources: AudioBufferSourceNode[] = [];
  let openHat: AudioBufferSourceNode | null = null;
  const groups = new Map<number, { src: AudioBufferSourceNode; cut: GainNode }>();
  // MIDI-blokken op hetzelfde spoor spelen de kit via de GM-map; zonder blijft het precies als vroeger.
  let hits = hitsInRange(clips, kit.patterns, o.from, o.to, o.originBar, o.map);
  if (o.notes?.length) hits = [...hits, ...noteHits(kit.pads, o.notes, o.from, o.to, o.originBar, o.map)].sort((a, b) => a.time - b.time);
  for (const h of hits) {
    const pad = kit.pads.find((p) => p.id === h.padId);
    const chain = chains.get(h.padId);
    if (!pad || !chain) continue;
    const at = o.startAt + h.time;
    if (at < o.now - 0.005) continue;
    const group = pad.choke && pad.choke > 0 ? pad.choke : 0;
    if (group) {
      const prev = groups.get(group);
      if (prev) {
        prev.cut.gain.setValueAtTime(1, Math.max(at, o.now));
        prev.cut.gain.linearRampToValueAtTime(0, Math.max(at, o.now) + 0.005);
        try {
          prev.src.stop(Math.max(at, o.now) + 0.006);
        } catch {
          // al gestopt
        }
      }
    }
    if (!group && pad.sound === "hatClosed" && openHat) {
      try {
        openHat.stop(at);
      } catch {
        // al gestopt
      }
      openHat = null;
    }
    const src = ctx.createBufferSource();
    src.buffer = padBuffer(ctx, pad);
    src.playbackRate.value = Math.pow(2, (pad.tune ?? 0) / 12);
    const v = ctx.createGain();
    v.gain.value = h.velocity;
    const start = Math.max(at, o.now);
    const end = applyDecay(v, pad, h.velocity, start);
    src.connect(v);
    if (group) {
      // Een eigen gain om af te kappen (los van aanslag en uitsterven).
      const cut = ctx.createGain();
      v.connect(cut);
      cut.connect(chain);
      groups.set(group, { src, cut });
    } else v.connect(chain);
    src.start(start);
    if (end !== null) src.stop(end + 0.001);
    sources.push(src);
    if (!group && pad.sound === "hatOpen") openHat = src;
  }
  return sources;
}
