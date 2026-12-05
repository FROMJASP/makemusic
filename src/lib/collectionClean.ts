// Favorieten in de browser, zoals de Collections van Ableton (Jasper, 5-12-2026): zeven
// gekleurde labels, te hernoemen, op samples, instrumenten, effecten, plug-ins en clips.
// Regels zonder React, zodat de server (/api/prefs) dezelfde schoonmaak en samenvoeging
// gebruikt. Samenvoegen zonder verlies: per label en per ding wint de nieuwste stand
// (`t`); een ding zonder labels blijft als merkteken staan, zodat weghalen ook telt.

export const LABEL_COUNT = 7;
export const MAX_ITEMS = 5000;

export interface CollLabel {
  /** 1 tot 7; ook de sneltoets. */
  id: number;
  name: string;
  color: string;
  t: number;
}

export type CollKind = "sample" | "device" | "clip";

export interface CollItem {
  /** De sleutel van de rij in de browser (`f:<pad>`, `c:<take>`, `i:`, `e:`, `p:`). */
  key: string;
  name: string;
  kind: CollKind;
  /** Bibliotheekpad van een sample. */
  path?: string;
  /** Een instrument of effect (BrowserDevice als json). */
  device?: unknown;
  /** De take of clip van een clip. */
  take?: string;
  labels: number[];
  t: number;
}

export interface CollSync {
  labels: CollLabel[];
  items: CollItem[];
}

export const DEFAULT_LABELS: CollLabel[] = [
  { id: 1, name: "Red", color: "#e5484d", t: 0 },
  { id: 2, name: "Yellow", color: "#e2c32b", t: 0 },
  { id: 3, name: "Green", color: "#46a758", t: 0 },
  { id: 4, name: "Teal", color: "#12a594", t: 0 },
  { id: 5, name: "Blue", color: "#3e63dd", t: 0 },
  { id: 6, name: "Purple", color: "#8e4ec6", t: 0 },
  { id: 7, name: "Gray", color: "#8b8d98", t: 0 },
];

const num = (x: unknown, d = 0) => (typeof x === "number" && Number.isFinite(x) ? x : d);
const str = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");

export function cleanCollSync(x: unknown): CollSync {
  const o = (x && typeof x === "object" ? x : {}) as { labels?: unknown; items?: unknown };
  const given = Array.isArray(o.labels) ? o.labels : [];
  const labels = DEFAULT_LABELS.map((d) => {
    const l = given.find((g) => g && typeof g === "object" && (g as CollLabel).id === d.id) as Partial<CollLabel> | undefined;
    if (!l) return { ...d };
    const name = str(l.name, 40).trim();
    return { id: d.id, name: name || d.name, color: d.color, t: num(l.t) };
  });
  const seen = new Set<string>();
  const items: CollItem[] = [];
  for (const raw of Array.isArray(o.items) ? o.items : []) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Partial<CollItem>;
    const key = str(r.key, 2000);
    if (!key || seen.has(key)) continue;
    const kind = r.kind === "sample" || r.kind === "device" || r.kind === "clip" ? r.kind : null;
    if (!kind) continue;
    let device: unknown;
    if (kind === "device") {
      try {
        if (JSON.stringify(r.device ?? null).length > 4000) continue;
      } catch {
        continue;
      }
      device = r.device;
      if (!device || typeof device !== "object") continue;
    }
    seen.add(key);
    const labels = [...new Set((Array.isArray(r.labels) ? r.labels : []).filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= LABEL_COUNT))].sort();
    items.push({
      key,
      name: str(r.name, 200),
      kind,
      ...(kind === "sample" ? { path: str(r.path, 2000) } : {}),
      ...(kind === "device" ? { device } : {}),
      ...(kind === "clip" ? { take: str(r.take, 200) } : {}),
      labels,
      t: num(r.t),
    });
  }
  // Te veel: eerst de merktekens (zonder labels), dan de oudste.
  if (items.length > MAX_ITEMS) {
    items.sort((a, b) => (a.labels.length ? 1 : 0) - (b.labels.length ? 1 : 0) || a.t - b.t);
    items.splice(0, items.length - MAX_ITEMS);
  }
  return { labels, items };
}

/** Twee standen samen: per label en per ding de nieuwste. Bij gelijke tijd wint `a`. */
export function mergeColl(a: CollSync, b: CollSync): CollSync {
  const labels = a.labels.map((l) => {
    const o = b.labels.find((x) => x.id === l.id);
    return o && o.t > l.t ? o : l;
  });
  const byKey = new Map<string, CollItem>();
  for (const i of a.items) byKey.set(i.key, i);
  for (const i of b.items) {
    const cur = byKey.get(i.key);
    if (!cur || i.t > cur.t) byKey.set(i.key, i);
  }
  return cleanCollSync({ labels, items: [...byKey.values()] });
}

/** Een label aan of uit op een ding. `item` is de nieuwste beschrijving (naam, pad, apparaat). */
export function toggleLabel(s: CollSync, item: Omit<CollItem, "labels" | "t">, label: number, now: number): CollSync {
  const cur = s.items.find((i) => i.key === item.key);
  const had = cur?.labels ?? [];
  const labels = label === 0 ? [] : had.includes(label) ? had.filter((l) => l !== label) : [...had, label].sort();
  const next: CollItem = { ...item, labels, t: Math.max(now, (cur?.t ?? 0) + 1) };
  return { ...s, items: [...s.items.filter((i) => i.key !== item.key), next] };
}

export function renameLabel(s: CollSync, id: number, name: string, now: number): CollSync {
  return { ...s, labels: s.labels.map((l) => (l.id === id ? { ...l, name: name.trim().slice(0, 40) || DEFAULT_LABELS[id - 1].name, t: Math.max(now, l.t + 1) } : l)) };
}

/** De dingen met dit label, in de volgorde waarin ze het kregen. */
export function itemsWith(s: CollSync, label: number): CollItem[] {
  return s.items.filter((i) => i.labels.includes(label)).sort((a, b) => a.t - b.t);
}
