// Liedtekst per noot in de notatie (stap 7 van docs/notatie.md). Geen React; ScoreEditor.tsx tekent en bewerkt het, de
// controles staan met de hand uitgeschreven in scripts/verify-lyrics.ts.
//
// Een noot draagt één lettergreep in `Note.lyric`. Loopt het woord door naar de volgende lettergreep, dan eindigt hij op
// "-" (zoals je hem typt in MuseScore en Sibelius): "Hap-" en dan "py". Onder de balk staat de lettergreep zonder het
// streepje en tussen twee lettergrepen van één woord een streepje. Uit een tekst (het Notes-paneel) splitst `syllables`
// woorden op spaties en lettergrepen op "-"; een losse "_" is een noot zonder lettergreep (een melisme). Kopjes ("# Verse")
// en regels tussen haken ("[Chorus]") tellen niet.

export type Syllabic = "single" | "begin" | "middle" | "end";

/** De lettergrepen van een tekst, op volgorde; null is een noot zonder lettergreep. */
export function syllables(text: string): (string | null)[] {
  const out: (string | null)[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || /^\[.*\]$/.test(line)) continue;
    for (const word of line.split(/\s+/)) {
      if (word === "_") {
        out.push(null);
        continue;
      }
      const parts = word.split("-").filter((p) => p.length);
      parts.forEach((p, i) => out.push(i < parts.length - 1 ? `${p}-` : p));
    }
  }
  return out;
}

/** Plaats in een woord: uit de lettergreep zelf en die ervoor (die doorloopt als hij op "-" eindigt). */
export function syllabicOf(prev: string | undefined, cur: string): Syllabic {
  const from = !!prev && prev.endsWith("-");
  const on = cur.endsWith("-");
  return from ? (on ? "middle" : "end") : on ? "begin" : "single";
}

/** De tekst onder de noot: zonder het streepje aan het eind. */
export const lyricText = (l: string) => (l.endsWith("-") ? l.slice(0, -1) : l);

/**
 * Lettergrepen op de noten zetten: `onsets` is per begin (op volgorde van tijd) de noot die de tekst krijgt. Begint bij
 * de eerste noot; een null slaat een noot over. Geeft per noot-id de lettergreep (null: wissen).
 */
export function assignLyrics(onsets: string[], syl: (string | null)[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  onsets.forEach((id, i) => {
    if (i < syl.length) out.set(id, syl[i]);
  });
  return out;
}

/** De lettergreep zoals de gebruiker hem intypt, schoongemaakt: geen spaties, hooguit één "-" aan het eind. */
export function cleanLyric(typed: string): string | null {
  const t = typed.replace(/\s+/g, "").replace(/-+$/, "-");
  return t && t !== "-" ? t : null;
}
