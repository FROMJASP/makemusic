// Liedtekst per noot in de notatie (stap 7 van docs/notatie.md). Geen React; ScoreEditor.tsx tekent en bewerkt het, de
// controles staan met de hand uitgeschreven in scripts/verify-lyrics.ts.
//
// Een noot draagt één lettergreep in `Note.lyric`. Loopt het woord door naar de volgende lettergreep, dan eindigt hij op
// "-" (zoals je hem typt in MuseScore en Sibelius): "Hap-" en dan "py". Onder de balk staat de lettergreep zonder het
// streepje en tussen twee lettergrepen van één woord een streepje. Uit een tekst (het Notes-paneel) splitst `syllables`
// woorden op spaties en lettergrepen op "-"; een losse "_" is een noot zonder lettergreep (een melisme). Kopjes ("# Verse")
// en regels tussen haken ("[Chorus]") tellen niet.
//
// Een lettergreep die op "_" eindigt houdt aan over de noten erna zonder lettergreep (een verlengstreep, MusicXML
// `<extend/>`), zoals je hem typt in MuseScore. Meer coupletten (verse 2, 3 ...) staan in `Note.verses` onder elkaar; het
// eerste blijft `Note.lyric`.

export type Syllabic = "single" | "begin" | "middle" | "end";

/** De lettergrepen van een tekst, op volgorde; null is een noot zonder lettergreep. */
export function syllables(text: string): (string | null)[] {
  const out: (string | null)[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || /^\[.*\]$/.test(line)) continue;
    for (const word of line.split(/\s+/)) {
      if (word === "_") {
        // De lettergreep ervoor houdt aan (als hij niet al doorloopt in zijn woord).
        let k = out.length - 1;
        while (k >= 0 && out[k] === null) k--;
        const prev = out[k];
        if (k >= 0 && prev && !prev.endsWith("-") && !prev.endsWith("_")) out[k] = `${prev}_`;
        out.push(null);
        continue;
      }
      const parts = word.split("-").filter((p) => p.length);
      // Een woord dat op "-" eindigt loopt door naar de volgende (na een melisme: "Glo- _ ri-a").
      const on = word.endsWith("-");
      parts.forEach((p, i) => out.push(i < parts.length - 1 || on ? `${p}-` : p));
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

/** De tekst onder de noot: zonder het streepje of de verlengstreep aan het eind. */
export const lyricText = (l: string) => (l.endsWith("-") || l.endsWith("_") ? l.slice(0, -1) : l);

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
  const t = typed.replace(/\s+/g, "").replace(/-+$/, "-").replace(/_+$/, "_").replace(/-_$/, "-");
  return t && t !== "-" && t !== "_" ? t : null;
}

/** Iets met liedtekst: een noot (midi.ts) of een noot uit een bestand (musicxml.ts). */
export interface Sung {
  lyric?: string;
  /** Couplet 2 en verder; null is een noot zonder lettergreep in dat couplet. */
  verses?: (string | null)[];
}

/** De lettergreep van couplet `v` (1 is `lyric`). */
export function verseOf(n: Sung, v: number): string | undefined {
  if (v <= 1) return n.lyric;
  return n.verses?.[v - 2] ?? undefined;
}

/** Een kopie met couplet `v` gezet (null wist); lege plekken achteraan `verses` verdwijnen. */
export function setVerse<T extends Sung>(n: T, v: number, l: string | null): T {
  const out = { ...n };
  if (v <= 1) {
    if (l) out.lyric = l;
    else delete out.lyric;
    return out;
  }
  const vs = [...(n.verses ?? [])];
  while (vs.length < v - 1) vs.push(null);
  vs[v - 2] = l;
  while (vs.length && !vs[vs.length - 1]) vs.pop();
  if (vs.length) out.verses = vs;
  else delete out.verses;
  return out;
}

/** Het hoogste couplet met tekst (0 zonder liedtekst). */
export function verseCount(notes: Sung[]): number {
  let n = 0;
  for (const x of notes) {
    if (x.lyric) n = Math.max(n, 1);
    (x.verses ?? []).forEach((l, i) => {
      if (l) n = Math.max(n, i + 2);
    });
  }
  return n;
}

/** Een tekst in coupletten: een kopje "# Verse 2" (of Couplet, Vers, Strophe) begint een nieuw couplet; andere kopjes niet.
 *  Wat voor het eerste kopje staat hoort bij het eerste couplet. */
export function versesFrom(text: string): (string | null)[][] {
  const parts: string[][] = [[]];
  for (const raw of text.split("\n")) {
    if (/^#+\s*(verse|couplet|vers|strophe)\b/i.test(raw.trim())) {
      if (parts[parts.length - 1].some((l) => l.trim() && !l.trim().startsWith("#"))) parts.push([]);
      continue;
    }
    parts[parts.length - 1].push(raw);
  }
  return parts.map((p) => syllables(p.join("\n"))).filter((x) => x.length);
}

/** Verlengstrepen in een rij begins (de lettergreep per begin, undefined zonder): van een lettergreep op "_" tot het laatste
 *  begin zonder lettergreep erna. Zonder zo'n begin geen streep. */
export function extenders(lyrics: (string | null | undefined)[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  lyrics.forEach((l, i) => {
    if (!l || !l.endsWith("_")) return;
    let j = i;
    while (j + 1 < lyrics.length && !lyrics[j + 1]) j++;
    if (j > i) out.push({ from: i, to: j });
  });
  return out;
}
