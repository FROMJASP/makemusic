// A/B per insert (zoals Ableton 12.3): twee standen van een effect of plug-in.
// De stand die klinkt staat gewoon in `params` (en bij een plug-in in `state`);
// de andere stand bewaart het effect in `ab.other`. Wisselen ruilt die twee om,
// kopiëren zet de stand die klinkt ook in de andere. Alles is gewone projectdata,
// dus het gaat mee in opslaan en undo. Zonder `ab` is er alleen A.

export type AbSide = "a" | "b";

export interface AbStore {
  /** Welke stand nu klinkt. */
  on: AbSide;
  /** De andere stand: de knoppen, en bij een plug-in zijn toestand (base64). */
  other: { params: Record<string, number>; state?: string };
}

interface AbHolder {
  params: Record<string, number>;
  state?: string;
  ab?: AbStore;
}

export const abSide = (e: { ab?: AbStore }): AbSide => e.ab?.on ?? "a";

const snap = (e: AbHolder): AbStore["other"] => ({ params: { ...e.params }, ...(e.state !== undefined ? { state: e.state } : {}) });

/** Naar de andere stand. Bestaat die nog niet, dan begint hij als kopie van wat nu klinkt. */
export function abSwitch<T extends AbHolder>(e: T): T {
  const other = e.ab?.other ?? snap(e);
  const out = { ...e, params: { ...other.params }, ab: { on: abSide(e) === "a" ? "b" : "a", other: snap(e) } } as T;
  if (other.state !== undefined) out.state = other.state;
  else delete out.state;
  return out;
}

/** Naar een bepaalde stand (doet niets als die al klinkt). */
export const abSelect = <T extends AbHolder>(e: T, side: AbSide): T => (abSide(e) === side ? e : abSwitch(e));

/** De stand die klinkt ook in de andere zetten (A naar B als A klinkt, anders B naar A). */
export function abCopy<T extends AbHolder>(e: T): T {
  return { ...e, ab: { on: abSide(e), other: snap(e) } };
}

/** Een handeling: naar A, naar B, wisselen of kopiëren. */
export type AbOp = "a" | "b" | "switch" | "copy";

export const abApply = <T extends AbHolder>(e: T, op: AbOp): T => (op === "copy" ? abCopy(e) : op === "switch" ? abSwitch(e) : abSelect(e, op));

/**
 * A/B op een instrument-plug-in: alleen de toestand (een instrument heeft geen eigen knoppen). Zelfde regels als een
 * insert; `ab.other.params` blijft leeg.
 */
export function abInstrument<T extends { state?: string; ab?: AbStore }>(inst: T, op: AbOp): T {
  const { params: _params, ...rest } = abApply({ ...inst, params: {} as Record<string, number> }, op);
  void _params;
  return rest as unknown as T;
}

/** Of de twee standen verschillen (dan heeft wisselen zin om te horen). */
export function abDiffers(e: AbHolder): boolean {
  if (!e.ab) return false;
  const a = e.params;
  const b = e.ab.other.params;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return true;
  return (e.state ?? "") !== (e.ab.other.state ?? "");
}
