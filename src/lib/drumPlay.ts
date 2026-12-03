// Drums laten klinken, in een gewone of een offline geluidscontext. Gedeeld door
// het afspelen in de studio en het exporteren, zodat ze hetzelfde klinken.

import type { TimeMap } from "./tempoMap";
import { renderDrum, type DrumSound } from "./drumSynth";
import { hitsInRange, noteHits, type DrumClip, type DrumKit } from "./drums";
import type { MidiClip } from "./midi";

const buffers = new WeakMap<BaseAudioContext, Map<DrumSound, AudioBuffer>>();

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
  src.buffer = bufferFor(ctx, pad.sound);
  src.playbackRate.value = Math.pow(2, (pad.tune ?? 0) / 12);
  const g = ctx.createGain();
  g.gain.value = Math.pow(10, (pad.volumeDb ?? 0) / 20) * KIT_LEVEL;
  src.connect(g);
  g.connect(out);
  src.start(at);
}

/**
 * De slagen van een drumspoor tussen maat `from` en `to` inplannen. Elke pad
 * heeft zijn eigen volume, pan en stemming; een gesloten hi-hat kapt een open
 * hi-hat af, zoals bij een echt drumstel.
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
  // MIDI-blokken op hetzelfde spoor spelen de kit via de GM-map; zonder blijft het precies als vroeger.
  let hits = hitsInRange(clips, kit.patterns, o.from, o.to, o.originBar, o.map);
  if (o.notes?.length) hits = [...hits, ...noteHits(kit.pads, o.notes, o.from, o.to, o.originBar, o.map)].sort((a, b) => a.time - b.time);
  for (const h of hits) {
    const pad = kit.pads.find((p) => p.id === h.padId);
    const chain = chains.get(h.padId);
    if (!pad || !chain) continue;
    const at = o.startAt + h.time;
    if (at < o.now - 0.005) continue;
    if (pad.sound === "hatClosed" && openHat) {
      try {
        openHat.stop(at);
      } catch {
        // al gestopt
      }
      openHat = null;
    }
    const src = ctx.createBufferSource();
    src.buffer = bufferFor(ctx, pad.sound);
    src.playbackRate.value = Math.pow(2, (pad.tune ?? 0) / 12);
    const v = ctx.createGain();
    v.gain.value = h.velocity;
    src.connect(v);
    v.connect(chain);
    src.start(Math.max(at, o.now));
    sources.push(src);
    if (pad.sound === "hatOpen") openHat = src;
  }
  return sources;
}
