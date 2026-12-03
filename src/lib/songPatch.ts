// Opslaan met alleen de wijziging (3-12-2026). Het verschil tussen twee standen van
// een project als een lijst kleine bewerkingen op een pad, zoals JSON Patch maar
// eenvoudiger: zetten of weghalen. Gedeeld door het scherm (`diff`) en de server
// (`apply`). Wat `diff(a, b)` geeft, maakt van `a` precies `b` (zie verify:theory,
// ook met willekeurige wijzigingen).
//
// - Objecten: per sleutel.
// - Lijsten van dezelfde lengte: per plek. Langer geworden: per plek plus wat erbij
//   kwam. Korter: de hele lijst opnieuw (weghalen midden in een lijst schuift alles op).
// - `undefined` telt als "er niet" (JSON laat het ook weg).

export type Seg = string | number;
/** Met `v` zetten, zonder `v` weghalen. */
export type Op = { p: Seg[]; v?: unknown };

const BAD = new Set(["__proto__", "prototype", "constructor"]);

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export function diff(a: unknown, b: unknown, path: Seg[] = [], out: Op[] = []): Op[] {
  if (a === b) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (b.length < a.length) {
      out.push({ p: path, v: b });
      return out;
    }
    for (let i = 0; i < b.length; i++) {
      if (i < a.length) diff(a[i], b[i], [...path, i], out);
      else out.push({ p: [...path, i], v: b[i] === undefined ? null : b[i] });
    }
    return out;
  }
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(b)) {
      if (b[k] === undefined) continue;
      if (a[k] === undefined) out.push({ p: [...path, k], v: b[k] });
      else diff(a[k], b[k], [...path, k], out);
    }
    for (const k of Object.keys(a)) if (a[k] !== undefined && b[k] === undefined) out.push({ p: [...path, k] });
    return out;
  }
  // Getallen die alleen in JSON gelijk zijn (NaN, -0) niet eindeloos opnieuw sturen.
  if (typeof a === "number" && typeof b === "number" && JSON.stringify(a) === JSON.stringify(b)) return out;
  out.push({ p: path, v: b === undefined ? null : b });
  return out;
}

/** Klopt de vorm van een bewerking (van buiten, dus niets aannemen)? */
export function validOps(x: unknown): x is Op[] {
  return (
    Array.isArray(x) &&
    x.every(
      (o) =>
        isObj(o) &&
        Array.isArray(o.p) &&
        o.p.every((s) => (typeof s === "string" && !BAD.has(s)) || (typeof s === "number" && Number.isInteger(s) && s >= 0)),
    )
  );
}

/**
 * De bewerkingen toepassen op `doc` (wordt aangepast). Gooit een fout als een pad
 * niet bestaat of niet past: de server zegt dan "conflict" en het scherm stuurt het
 * hele project. Halverwege mislukt is `doc` half aangepast: pas toe op een verse
 * kopie en gooi die dan weg.
 */
export function apply<T>(doc: T, ops: Op[]): T {
  let root: unknown = doc;
  for (const op of ops) {
    if (op.p.length === 0) {
      if (!("v" in op)) throw new Error("het hele project weghalen");
      root = op.v;
      continue;
    }
    let at: unknown = root;
    for (let i = 0; i < op.p.length - 1; i++) {
      const s = op.p[i];
      if (BAD.has(String(s))) throw new Error("pad");
      if (Array.isArray(at) && typeof s === "number" && s < at.length) at = at[s];
      else if (isObj(at) && typeof s === "string" && Object.hasOwn(at, s)) at = at[s];
      else throw new Error(`pad bestaat niet: ${op.p.slice(0, i + 1).join(".")}`);
    }
    const last = op.p[op.p.length - 1];
    if (BAD.has(String(last))) throw new Error("pad");
    if (Array.isArray(at)) {
      if (typeof last !== "number" || last > at.length) throw new Error("plek in een lijst");
      if (!("v" in op)) throw new Error("weghalen uit een lijst");
      at[last] = op.v;
    } else if (isObj(at)) {
      if (typeof last !== "string") throw new Error("plek in een object");
      if ("v" in op) at[last] = op.v;
      else delete at[last];
    } else throw new Error("geen lijst of object");
  }
  return root as T;
}

function at(doc: unknown, path: Seg[]): unknown {
  let x = doc;
  for (const s of path) {
    if (Array.isArray(x) && typeof s === "number") x = x[s];
    else if (isObj(x) && typeof s === "string") x = x[s];
    else return undefined;
  }
  return x;
}

/**
 * Een wijziging tegen `base` geschikt maken voor `now` (een ander venster sloeg
 * intussen op). Toevoegingen achteraan een lijst die daar ook langer werd, gaan naar
 * het nieuwe eind: twee vensters die elk een spoor toevoegen houden er dan twee.
 * De rest blijft zoals het is (wie het laatst een waarde zet, wint).
 */
export function rebase(ops: Op[], base: unknown, now: unknown): Op[] {
  return ops.map((op) => {
    const last = op.p[op.p.length - 1];
    if (typeof last !== "number") return op;
    const parent = op.p.slice(0, -1);
    const b = at(base, parent);
    const n = at(now, parent);
    if (!Array.isArray(b) || !Array.isArray(n) || last < b.length || n.length <= b.length) return op;
    return { ...op, p: [...parent, last - b.length + n.length] };
  });
}
