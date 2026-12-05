// Het uiterlijk naast de kleuren (docs/themes.md, "Uiterlijk"): hoe regions en clips getekend
// worden, hoe de piano roll de aanslag toont, hoe ruim de spoorkoppen zijn en welke vorm de
// knoppen hebben. Hoort bij de indeling (Layout.look), dus bij een workspace. Zonder React.

export const CLIP_LOOKS = ["fill", "bar", "outline"] as const;
export const VELOCITY_LOOKS = ["shade", "bar"] as const;
export const DENSITIES = ["compact", "normal", "roomy"] as const;
export const BUTTON_SHAPES = ["square", "round", "pill"] as const;

export interface Look {
  /** fill: de hele clip in de spoorkleur (OhMyDAW, Ableton, Cubase); bar: een donker vlak met een gekleurde naambalk (Logic, FL Studio); outline: donker met een gekleurde rand. */
  clips: (typeof CLIP_LOOKS)[number];
  /** De aanslag van een noot: als lichtheid van de noot (OhMyDAW, Ableton), of als balkje in de noot (Cubase). Kleur naar aanslag is een keuze van de piano roll zelf (oogje). */
  velocity: (typeof VELOCITY_LOOKS)[number];
  /** Hoe ruim spoorkoppen en knoppen zijn. */
  density: (typeof DENSITIES)[number];
  /** Vierkante, ronde (lampjes) of pilvormige knoppen. */
  buttons: (typeof BUTTON_SHAPES)[number];
}

export const DEFAULT_LOOK: Look = { clips: "fill", velocity: "shade", density: "normal", buttons: "square" };

const pick = <T extends string>(list: readonly T[], v: unknown, d: T): T => ((list as readonly string[]).includes(v as string) ? (v as T) : d);

export function cleanLook(x: unknown): Look {
  const o = (x && typeof x === "object" ? x : {}) as Partial<Record<keyof Look, unknown>>;
  return {
    clips: pick(CLIP_LOOKS, o.clips, DEFAULT_LOOK.clips),
    velocity: pick(VELOCITY_LOOKS, o.velocity, DEFAULT_LOOK.velocity),
    density: pick(DENSITIES, o.density, DEFAULT_LOOK.density),
    buttons: pick(BUTTON_SHAPES, o.buttons, DEFAULT_LOOK.buttons),
  };
}

/** Het uiterlijk op <html> zetten, zodat de CSS het kan volgen (data-clips, data-vel, data-density, data-buttons). */
export function applyLook(l: Look): void {
  if (typeof document === "undefined") return;
  const d = document.documentElement.dataset;
  d.clips = l.clips;
  d.vel = l.velocity;
  d.density = l.density;
  d.buttons = l.buttons;
}
