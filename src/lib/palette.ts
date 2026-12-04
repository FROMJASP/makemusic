// Command palette (docs/palette.md, stap 6 van docs/gaten.md): alle commando's doorzoeken en uitvoeren, zoals de
// Actions-lijst van REAPER. Zoeken en ordenen zonder React, zodat scripts/verify-palette.ts het narekent.

export interface PaletteItem {
  id: string;
  name: string;
  /** De groep (Transport, Edit ...), doorzoekbaar met een lager gewicht. */
  group: string;
  /** De toets om te tonen, of "". */
  keys: string;
}

/** Zoveel laatst gebruikte commando's onthouden. */
export const RECENT_MAX = 8;

const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Hoe goed één zoekwoord op een tekst past, of null. Begin van de tekst 100, begin van een woord 80, ergens in de tekst
 * 50, anders de letters in volgorde (zoals "nwtr" in "New track"): 20 min 1 per overgeslagen teken, minstens 1.
 */
export function wordScore(word: string, text: string): number | null {
  if (!word) return 0;
  const t = norm(text);
  const w = norm(word);
  const at = t.indexOf(w);
  if (at === 0) return 100;
  if (at > 0) {
    // Ook een latere plek kan aan het begin van een woord staan ("track" in "New mono track").
    for (let i = at; i >= 0; i = t.indexOf(w, i + 1)) if (!/[a-z0-9]/.test(t[i - 1])) return 80;
    return 50;
  }
  let gaps = 0;
  let j = 0;
  for (let i = 0; i < t.length && j < w.length; i++) {
    if (t[i] === w[j]) j++;
    else if (j > 0) gaps++;
  }
  return j === w.length ? Math.max(1, 20 - gaps) : null;
}

/** Hoe goed een zoekvraag op een commando past, of null: elk woord moet in de naam passen, of anders in de groep (de helft). */
export function itemScore(query: string, item: PaletteItem): number | null {
  const words = query.trim().split(/\s+/).filter(Boolean);
  let sum = 0;
  for (const w of words) {
    const inName = wordScore(w, item.name);
    const inGroup = wordScore(w, item.group);
    const best = Math.max(inName ?? -1, inGroup === null ? -1 : Math.floor(inGroup / 2));
    if (best < 0) return null;
    sum += best;
  }
  if (words.length && norm(item.name) === norm(query.trim())) sum += 1000;
  return sum;
}

/**
 * De lijst om te tonen. Zonder zoekvraag eerst de laatst gebruikte (nieuwste bovenaan), dan de rest in hun eigen
 * volgorde. Met een zoekvraag alleen wat past, beste eerst; bij gelijke score wint een recent gebruikt commando, dan
 * de eigen volgorde.
 */
export function rankItems(query: string, items: PaletteItem[], recent: string[]): PaletteItem[] {
  const rec = (id: string) => {
    const i = recent.indexOf(id);
    return i < 0 ? recent.length : i;
  };
  if (!query.trim()) {
    const known = items.filter((x) => recent.includes(x.id)).sort((a, b) => rec(a.id) - rec(b.id));
    return [...known, ...items.filter((x) => !recent.includes(x.id))];
  }
  return items
    .map((item, order) => ({ item, order, score: itemScore(query, item) }))
    .filter((x): x is { item: PaletteItem; order: number; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score || rec(a.item.id) - rec(b.item.id) || a.order - b.order)
    .map((x) => x.item);
}

/** Een gebruikt commando vooraan in de lijst van laatst gebruikte, zonder dubbele, hooguit RECENT_MAX. */
export const remember = (recent: string[], id: string): string[] => [id, ...recent.filter((x) => x !== id)].slice(0, RECENT_MAX);

const KEY = "ohmydaw-palette-recent";

export function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function writeRecent(list: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Geen opslag (privévenster): dan onthoudt hij het niet.
  }
}
