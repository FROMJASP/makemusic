// Stabiele doorgevers naar de nieuwste functies van een component (docs/lanes-memo.md). Een gememoïseerde baan houdt zijn
// handlers van de laatste keer dat hij rendert; via deze doorgevers roepen ze toch de functies van de nieuwste render aan,
// zodat ze de stand van nu lezen (selectie, data). Geen React.

/** Per sleutel van `ref.current` een functie die bij elke aanroep de nieuwste versie aanroept. */
export function forwarders<T extends Record<string, (...args: never[]) => unknown>>(ref: { current: T }): T {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(ref.current)) out[k] = (...args: never[]) => ref.current[k](...args);
  return out as T;
}

/** Een set die altijd de inhoud van de nieuwste set laat zien (alleen lezen). */
export function liveSet<T>(get: () => ReadonlySet<T>): ReadonlySet<T> {
  return {
    has: (v: T) => get().has(v),
    get size() {
      return get().size;
    },
    forEach: (fn: (v: T, v2: T, s: ReadonlySet<T>) => void) => get().forEach(fn),
    entries: () => get().entries(),
    keys: () => get().keys(),
    values: () => get().values(),
    [Symbol.iterator]: () => get()[Symbol.iterator](),
  } as ReadonlySet<T>;
}
