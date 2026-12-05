// Wat je vanuit de browser op een spoor zet behalve geluid: een instrument of een
// effect, eigen of een plug-in van anderen. Gaat bij slepen als json mee onder
// DEVICE_DRAG; de studio zet hem erin (`applyDevice` in EditWindow).

import type { EffectType } from "@/lib/effects";
import type { PluginInfo } from "@/lib/engine";
import type { SynthPreset } from "@/lib/midi";

export type BrowserDevice =
  | { kind: "synth"; preset: SynthPreset }
  | { kind: "kit" }
  | { kind: "fx"; fx: Exclude<EffectType, "plugin"> }
  | { kind: "voiceChain" }
  | { kind: "plugin"; plugin: PluginInfo; instrument: boolean }
  /** Een chain uit je lijst (docs/rack.md): komt achter de inserts van het spoor. */
  | { kind: "chain"; id: string };

/** Het datatype bij slepen van een instrument of effect naar een spoor. */
export const DEVICE_DRAG = "application/x-ohmydaw-device";

/** Een instrument (vooraan in de keten) of een effect (in een insertvak). */
export const isInstrumentDevice = (d: BrowserDevice) => d.kind === "synth" || d.kind === "kit" || (d.kind === "plugin" && d.instrument);

export function readDevice(dt: DataTransfer): BrowserDevice | null {
  try {
    const raw = dt.getData(DEVICE_DRAG);
    return raw ? (JSON.parse(raw) as BrowserDevice) : null;
  } catch {
    return null;
  }
}

/**
 * Een sleepbeeld dat er als de studio uitziet (een pil met icoon en naam) in plaats van
 * de doorzichtige kopie van de rij die de browser zelf maakt.
 */
export function dragImage(dt: DataTransfer, name: string, icon: string) {
  if (typeof document === "undefined") return;
  const el = document.createElement("div");
  el.className = "dragpill";
  el.innerHTML = `${icon}<span></span>`;
  el.querySelector("span")!.textContent = name;
  document.body.appendChild(el);
  try {
    dt.setDragImage(el, -10, -12);
  } catch {
    // zonder eigen beeld de gewone kopie
  }
  setTimeout(() => el.remove(), 0);
}
