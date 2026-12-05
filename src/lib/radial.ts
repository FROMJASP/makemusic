// Het radial menu (pie menu, zoals in Blender): een toets vasthouden, de muis naar een vak bewegen en loslaten
// voert uit. Zo hoef je niet alle handelingen en sneltoetsen te onthouden: elk vak toont ook zijn sneltoets.
// De inhoud hangt af van waar je bent (een tijdselectie, een region, de playhead, de piano roll) en is per
// sneltoetsenset zelf in te delen. Geen React en geen browser hier, zodat het rekenwerk na te rekenen is
// (scripts/verify-radial.ts). Het tekenen staat in src/components/studio/RadialMenu.tsx.
//
// Een vak is een id uit het menuregister (src/lib/appMenu.ts): "cmd:<commando>" voor elk commando van de
// sneltoetsen, "region:<handeling>" voor de region onder de muis (EditWindow), "roll:<handeling>" voor de
// piano roll (PianoRoll.tsx), of "group:<naam>" voor een tweede ring.

/** Waar je bent als het menu opent. */
export type RadialPlace = "range" | "region" | "playhead" | "roll";
export const PLACES: RadialPlace[] = ["range", "region", "playhead", "roll"];

/** Een vak: een handeling, of een tweede ring met minder gebruikte handelingen. */
export interface RadialSlot {
  id: string;
  /** Alleen voor "group:": de vakken van de tweede ring. */
  sub?: string[];
}

export type RadialLayout = Record<RadialPlace, RadialSlot[]>;

/** Hoeveel vakken in een ring: acht richtingen, zoals Blender. */
export const RING = 8;
/** Het vaste vak onderaan elke eerste ring: het menu uitzetten (ook in Preferences). */
export const OFF_ID = "radial:off";
/** Vakken die je zelf kiest in de eerste ring (één richting is voor het vaste vak). */
export const USER_SLOTS = RING - 1;
/** De richting van het vaste vak: recht naar beneden. */
export const OFF_INDEX = 4;
/** Dode zone in het midden (pixels): daar loslaten doet niets. */
export const DEAD = 22;
/** Straal van de ring waarop de vakken staan (pixels). */
export const RADIUS = 118;
/** Vasthouden korter dan dit zonder vak te kiezen: het menu blijft open (kiezen met muis of pijltjes, dan Enter of klik). */
export const TAP_MS = 260;

/** De standaard (Jasper, 5-12-2026): wat je op die plek het vaakst wilt, de rest in "More". */
export const DEFAULT_LAYOUT: RadialLayout = {
  range: [
    { id: "cmd:split" },
    { id: "cmd:capture" },
    { id: "cmd:trimToSelection" },
    { id: "cmd:duplicate" },
    { id: "cmd:clear" },
    { id: "cmd:loopSelection" },
    { id: "group:more", sub: ["cmd:joinRegions", "cmd:insertTime", "cmd:removeTime", "cmd:quantizeAudio", "cmd:bounceInPlace", "cmd:punchFromSel", "cmd:copy", "cmd:paste"] },
  ],
  region: [
    { id: "region:fadeIn" },
    { id: "region:fadeOut" },
    { id: "region:normalize" },
    { id: "cmd:transposeUp" },
    { id: "region:toMidi" },
    { id: "region:fx" },
    { id: "group:more", sub: ["cmd:transposeDown", "region:reverse", "region:gain", "region:stripSilence", "cmd:capture", "cmd:crossfade", "cmd:duplicate", "region:menu"] },
  ],
  playhead: [
    { id: "cmd:split" },
    { id: "cmd:addMarker" },
    { id: "cmd:autoPunch" },
    { id: "cmd:insertTime" },
    { id: "cmd:paste" },
    { id: "cmd:loop" },
    { id: "group:more", sub: ["cmd:quickPunch", "cmd:nextMarker", "cmd:prevMarker", "cmd:markerList", "cmd:nextTransient", "cmd:prevTransient", "cmd:captureMidi", "cmd:newMono"] },
  ],
  roll: [
    { id: "roll:quantize" },
    { id: "roll:legato" },
    { id: "roll:chord" },
    { id: "roll:up" },
    { id: "roll:down" },
    { id: "roll:duplicate" },
    { id: "group:more", sub: ["roll:octUp", "roll:octDown", "roll:join", "roll:chop", "roll:mute", "roll:reverse", "roll:seventh", "roll:delete"] },
  ],
};

/** Handelingen die geen commando zijn, per plek (voor het indelen); de rest zijn de commando's. */
export const PLACE_ACTIONS: Record<RadialPlace, string[]> = {
  range: [],
  region: ["region:fadeIn", "region:fadeOut", "region:normalize", "region:gain", "region:reverse", "region:stripSilence", "region:toMidi", "region:toMidiDrums", "region:toMidiChords", "region:fx", "region:menu"],
  playhead: [],
  roll: ["roll:quantize", "roll:quantizeStart", "roll:legato", "roll:chord", "roll:seventh", "roll:power", "roll:up", "roll:down", "roll:octUp", "roll:octDown", "roll:duplicate", "roll:join", "roll:chop", "roll:mute", "roll:reverse", "roll:invert", "roll:flam", "roll:delete"],
};

const ID = /^(cmd|region|roll):[A-Za-z0-9]+$/;

/** Een ingedeelde plek opschonen: geldige ids, hoogstens zeven vakken, een tweede ring hoogstens acht. */
export function cleanPlace(raw: unknown, fallback: RadialSlot[], known: (id: string) => boolean): RadialSlot[] {
  if (!Array.isArray(raw)) return fallback;
  const out: RadialSlot[] = [];
  for (const x of raw) {
    if (out.length >= USER_SLOTS) break;
    if (!x || typeof x !== "object") continue;
    const id = (x as RadialSlot).id;
    if (typeof id !== "string") continue;
    if (id.startsWith("group:")) {
      const sub = Array.isArray((x as RadialSlot).sub) ? (x as RadialSlot).sub!.filter((s): s is string => typeof s === "string" && (s === "" || (ID.test(s) && known(s)))).slice(0, RING) : [];
      out.push({ id: /^group:[a-z0-9-]{1,24}$/.test(id) ? id : "group:more", sub });
    } else if (id === "" || (ID.test(id) && known(id))) out.push({ id });
  }
  return out;
}

/** Een hele indeling opschonen (wat ontbreekt of kapot is, wordt de standaard). */
export function cleanLayout(raw: unknown, known: (id: string) => boolean): RadialLayout {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(PLACES.map((p) => [p, cleanPlace(r[p], DEFAULT_LAYOUT[p], known)])) as RadialLayout;
}

/**
 * De vakken van een ring op hun richting: index 0 is boven, dan met de klok mee in stappen van 45°. De eerste
 * ring krijgt het vaste vak onderaan (richting 4); de zelf gekozen vakken vullen de andere richtingen in volgorde
 * (boven, rechtsboven, rechts, rechtsonder, linksonder, links, linksboven). Een leeg vak ("") blijft leeg.
 */
export function ringOf(slots: readonly string[], withOff: boolean): (string | null)[] {
  const ring: (string | null)[] = Array(RING).fill(null);
  const free = withOff ? [0, 1, 2, 3, 5, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7];
  if (withOff) ring[OFF_INDEX] = OFF_ID;
  slots.slice(0, free.length).forEach((id, i) => (ring[free[i]] = id || null));
  return ring;
}

/** De richting (0 tot 7) waarin de muis staat ten opzichte van het midden, of -1 in de dode zone. */
export function pickSlot(dx: number, dy: number, dead = DEAD): number {
  if (Math.hypot(dx, dy) < dead) return -1;
  // Hoek vanaf boven, met de klok mee (y loopt op het scherm naar beneden).
  const a = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return ((Math.round(a / 45) % RING) + RING) % RING;
}

/** De plek van richting `i` op de ring (ten opzichte van het midden). */
export function slotPos(i: number, r = RADIUS): { x: number; y: number } {
  const a = (i * Math.PI) / 4;
  return { x: Math.round(Math.sin(a) * r * 1000) / 1000, y: Math.round(-Math.cos(a) * r * 1000) / 1000 };
}

/**
 * Met de pijltjes kiezen: van richting `at` (of -1, niets) naar de volgende gevulde richting. Boven en onder
 * springen naar 0 en 4, links en rechts lopen de ring rond (rechts met de klok mee). Lege richtingen worden
 * overgeslagen; staat er in de gevraagde richting niets, dan blijft de keuze staan.
 */
export function arrowPick(ring: readonly (string | null)[], at: number, key: "Up" | "Down" | "Left" | "Right"): number {
  const filled = (i: number) => !!ring[i];
  if (key === "Up" || key === "Down") {
    const want = key === "Up" ? 0 : 4;
    if (filled(want)) return want;
    // De dichtstbijzijnde gevulde richting naar die kant.
    const near = key === "Up" ? [7, 1, 6, 2] : [3, 5, 2, 6];
    return near.find(filled) ?? at;
  }
  const step = key === "Right" ? 1 : -1;
  const start = at < 0 ? (key === "Right" ? 7 : 1) : at;
  for (let k = 1; k <= RING; k++) {
    const i = (((start + step * k) % RING) + RING) % RING;
    if (filled(i)) return i;
  }
  return at;
}

/**
 * Waar het midden van het menu komt: op de muis, maar zo dat de hele ring (straal plus een vak) in beeld blijft.
 * `margin` is hoeveel ruimte een vak naast zijn plek nodig heeft (links en rechts staat een vak buiten zijn plek).
 */
/** Hoe breed een vak hoogstens is (CSS max-width van .radial-item plus rand): links en rechts moet dat erbij passen. */
export const ITEM_W = 210;
export function placeCenter(x: number, y: number, vw: number, vh: number, r = RADIUS, margin = { x: ITEM_W - 12, y: 22 }): { x: number; y: number } {
  const ex = r + margin.x;
  const ey = r + margin.y;
  const cx = vw < 2 * ex ? vw / 2 : Math.min(vw - ex, Math.max(ex, x));
  const cy = vh < 2 * ey ? vh / 2 : Math.min(vh - ey, Math.max(ey, y));
  return { x: cx, y: cy };
}

/** De plek kiezen uit wat er is: de piano roll onder de muis, anders een tijdselectie, een region, of de playhead. */
export function placeOf(o: { overRoll: boolean; selection: boolean; region: boolean }): RadialPlace {
  if (o.overRoll) return "roll";
  if (o.selection) return "range";
  if (o.region) return "region";
  return "playhead";
}

/**
 * Wat loslaten doet. `held` is hoe lang de toets ingedrukt was (ms), `at` de gekozen richting (-1 niets).
 * Een vak gekozen: uitvoeren. Niets gekozen en kort getikt: open laten (kiezen met muis of pijltjes).
 * Niets gekozen na vasthouden: dicht.
 */
export function onRelease(held: number, at: number): "run" | "stay" | "close" {
  if (at >= 0) return "run";
  return held < TAP_MS ? "stay" : "close";
}
