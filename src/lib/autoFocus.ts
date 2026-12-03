// De automation-stand (zoals in Bitwig 6): één toets, en op elk spoor staat de
// automationbaan van de knop die je het laatst aanraakte. Raak je de pan aan, dan
// staat op alle sporen de pan; een schuif van de compressor geeft op elk spoor met
// een compressor (dezelfde, geteld van links) diezelfde schuif. Nog een keer de
// toets zet de banen terug zoals ze waren. Geen React hier (verify:theory).

import type { Effect, EffectType } from "./effects";
import { fxKey, parseFx } from "./automation";
import { parseSendKey, sendKey } from "./sends";

/** Een parameter los van het spoor waar hij op zit. */
export type FocusParam =
  | { kind: "volume" }
  | { kind: "pan" }
  /** Een send naar spoor `to`. */
  | { kind: "send"; to: string }
  /** Schuif `param` van het `nth` effect van soort `type` (0 is het eerste van links). */
  | { kind: "fx"; type: EffectType; nth: number; param: string };

export interface FocusOwner {
  inserts: Effect[];
  sends: { id: string; to: string }[];
  /** De master heeft geen pan. */
  pan: boolean;
}

/** Wat de lijn `key` van een spoor in het algemeen is (null: onbekend). */
export function focusOf(key: string, o: FocusOwner): FocusParam | null {
  if (key === "volume") return { kind: "volume" };
  if (key === "pan") return { kind: "pan" };
  const sid = parseSendKey(key);
  if (sid) {
    const snd = o.sends.find((x) => x.id === sid);
    return snd ? { kind: "send", to: snd.to } : null;
  }
  const fx = parseFx(key);
  if (!fx) return null;
  const e = o.inserts.find((x) => x.id === fx.id);
  if (!e) return null;
  const nth = o.inserts.filter((x) => x.type === e.type).indexOf(e);
  return { kind: "fx", type: e.type, nth, param: fx.param };
}

/** De lijn op dit spoor die bij `f` hoort (null: dit spoor heeft hem niet). */
export function keyFor(f: FocusParam, o: FocusOwner): string | null {
  if (f.kind === "volume") return "volume";
  if (f.kind === "pan") return o.pan ? "pan" : null;
  if (f.kind === "send") {
    const snd = o.sends.find((x) => x.to === f.to);
    return snd ? sendKey(snd.id) : null;
  }
  const e = o.inserts.filter((x) => x.type === f.type)[f.nth];
  return e ? fxKey(e.id, f.param) : null;
}

/** De open banen in de stand: per spoor de lijn van `f`, sporen zonder die lijn geen baan. */
export function focusLanes(f: FocusParam, owners: Record<string, FocusOwner>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, o] of Object.entries(owners)) {
    const k = keyFor(f, o);
    if (k) out[id] = k;
  }
  return out;
}

export const sameFocus = (a: FocusParam | null | undefined, b: FocusParam | null | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
