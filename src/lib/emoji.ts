// Emoji: de lijst (lui geladen uit emojiData.ts, ~36 KB gzip), zoeken, recent gebruikt en
// teksten veilig inkorten. Geen React hier. De kiezer zelf staat in EmojiPicker.tsx.

export interface Emoji {
  e: string;
  /** Naam zoals Slack hem kent (slug): "grinning_face". */
  name: string;
  words: string[];
  group: EmojiGroup;
}
export const EMOJI_GROUP_IDS = ["smileys", "people", "nature", "food", "travel", "activities", "objects", "symbols", "flags"] as const;
export type EmojiGroup = (typeof EMOJI_GROUP_IDS)[number];
/** Een teken per groep, voor de knopjes bovenin de kiezer. */
export const GROUP_ICON: Record<EmojiGroup, string> = { smileys: "😀", people: "👋", nature: "🌿", food: "🍎", travel: "🚗", activities: "⚽", objects: "🎧", symbols: "💜", flags: "🏳️" };

let all: Emoji[] | null = null;
let loading: Promise<Emoji[]> | null = null;

export function parseEmojiData(groups: Record<string, string>): Emoji[] {
  const out: Emoji[] = [];
  for (const g of EMOJI_GROUP_IDS) {
    for (const line of (groups[g] ?? "").split("\n")) {
      if (!line) continue;
      const [e, name, ...words] = line.split(" ");
      out.push({ e, name, words, group: g });
    }
  }
  return out;
}

export function loadEmoji(): Promise<Emoji[]> {
  if (all) return Promise.resolve(all);
  loading ??= import("./emojiData").then((m) => (all = parseEmojiData(m.EMOJI_GROUPS)));
  return loading;
}
export const emojiNow = () => all;

/** Wat je zoekt, met de best passende eerst: naam begint ermee, dan een woord van de naam, dan een zoekwoord, dan ergens erin. */
export function searchEmoji(list: Emoji[], query: string, limit = 200): Emoji[] {
  const q = query.trim().toLowerCase().replace(/^:/, "").replace(/\s+/g, "_");
  if (!q) return list.slice(0, limit);
  const scored: [number, number, Emoji][] = [];
  list.forEach((x, i) => {
    let s = -1;
    if (x.name === q) s = 0;
    else if (x.name.startsWith(q)) s = 1;
    else if (x.name.split("_").some((w) => w.startsWith(q))) s = 2;
    else if (x.words.some((w) => w === q)) s = 2;
    else if (x.words.some((w) => w.startsWith(q))) s = 3;
    else if (x.name.includes(q)) s = 4;
    if (s >= 0) scored.push([s, i, x]);
  });
  // Bij gelijke score de kortste naam eerst: :fi geeft fire voor firefighter.
  scored.sort((a, b) => a[0] - b[0] || a[2].name.length - b[2].name.length || a[1] - b[1]);
  return scored.slice(0, limit).map((x) => x[2]);
}

// ---- recent gebruikt (per computer)
const RECENT = "ohmydaw-emoji-recent";
export function recentEmoji(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 24) : [];
  } catch {
    return [];
  }
}
export function rememberEmoji(e: string) {
  try {
    localStorage.setItem(RECENT, JSON.stringify([e, ...recentEmoji().filter((x) => x !== e)].slice(0, 24)));
  } catch {}
}

// ---- tekst met emoji veilig behandelen
const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
/** De tekens zoals je ze ziet: een emoji met huidskleur of een vlag is één teken. */
export function graphemes(s: string): string[] {
  if (seg) return Array.from(seg.segment(s), (x) => x.segment);
  return Array.from(s);
}
/** Hoogstens `n` zichtbare tekens: nooit een emoji doormidden (dan blijft een los halve teken over). */
export function sliceGraphemes(s: string, n: number): string {
  if (s.length <= n) return s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
  return graphemes(s).slice(0, n).join("");
}
/** Zonder emoji (voor plekken die ze niet aankunnen); wat overblijft netjes. */
export function withoutEmoji(s: string): string {
  return s.replace(/\p{Extended_Pictographic}(‍\p{Extended_Pictographic}|[️⃣]|\p{Emoji_Modifier})*|\p{Regional_Indicator}{2}/gu, "").replace(/\s+/g, " ").trim();
}

/** `:naam` vlak voor de cursor (zoals in Slack): het stuk na de dubbele punt, of null. */
export function colonQuery(before: string): string | null {
  const m = /(?:^|[\s(["'])(:[a-z0-9_+-]{2,30})$/i.exec(before);
  return m ? m[1].slice(1) : null;
}
