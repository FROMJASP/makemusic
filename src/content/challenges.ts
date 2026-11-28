// Challenges zijn sjablonen, geen vaste toonsoorten. Je kiest zelf in welke
// toonsoort je er een doet; de eisen worden om die keuze heen gebouwd. Bij
// challenges die van toonsoort wisselen kies je er twee, en dan is de tweede het doel.

import { Constraint } from "@/lib/constraints";
import { Key } from "@/lib/theory";
import { Lang } from "@/i18n/dict";

export interface QuestText {
  title: string;
  brief: string;
}

export interface Challenge {
  id: string;
  order: number;
  /**
   * Alleen in majeur. Trappen als I-V-vi-IV en "eindigt op I" zijn majeur-trappen;
   * in mineur is de tonica i en klopt de opdracht niet.
   */
  majorOnly?: boolean;
  /** Eén toonsoort, of twee als de challenge van de ene naar de andere gaat. */
  keySlots: 1 | 2;
  /** De beperkingen, gebouwd om de gekozen toonsoort(en) heen. */
  constraints: (a: Key, b?: Key) => Constraint[];
  text: Record<Lang, QuestText>;
}

export const CHALLENGES: Challenge[] = [
  {
    id: "verse-chorus",
    order: 1,
    keySlots: 1,
    constraints: (a) => [
      { kind: "key", key: a },
      { kind: "sections", required: ["verse", "chorus"] },
      { kind: "minBars", count: 8 },
      { kind: "diatonicOnly" },
    ],
    text: {
      nl: {
        title: "Couplet en refrein",
        brief: "Schrijf een couplet en een refrein, alleen met de zeven akkoorden van je toonsoort.",
      },
      en: {
        title: "Verse and chorus",
        brief: "Write a verse and a chorus using only the seven chords of your key.",
      },
    },
  },
  {
    id: "second-voice-triads",
    order: 2,
    keySlots: 1,
    constraints: (a) => [
      { kind: "key", key: a },
      { kind: "minBars", count: 8 },
      { kind: "triadLine", minBars: 8 },
      { kind: "inversions", min: 2 },
    ],
    text: {
      nl: {
        title: "Tweede partij in triads",
        brief: "Zet onder je akkoorden een tweede partij die dezelfde akkoorden als triads speelt.",
      },
      en: {
        title: "A second voice in triads",
        brief: "Add a second voice under your chords that plays the same chords as triads.",
      },
    },
  },
  {
    id: "hanging-verse",
    majorOnly: true,
    order: 3,
    keySlots: 1,
    constraints: (a) => [
      { kind: "key", key: a },
      { kind: "sections", required: ["verse", "chorus"] },
      { kind: "endsOn", numeral: "V", section: "verse" },
      { kind: "endsOn", numeral: "I", section: "chorus" },
    ],
    text: {
      nl: {
        title: "Laat het couplet hangen",
        brief: "Schrijf een couplet dat op de V eindigt en een refrein dat op de I eindigt.",
      },
      en: {
        title: "Leave the verse hanging",
        brief: "Write a verse that ends on the V and a chorus that ends on the I.",
      },
    },
  },
  {
    id: "across-the-neck",
    order: 4,
    keySlots: 1,
    constraints: (a) => [
      { kind: "key", key: a },
      { kind: "minBars", count: 8 },
      { kind: "triadLine", minBars: 8 },
      { kind: "stringSets", min: 3 },
      { kind: "inversions", min: 3 },
    ],
    text: {
      nl: {
        title: "Eén akkoord, vier plekken",
        brief: "Schrijf iets waarbij de triad-partij minstens drie verschillende snarensets gebruikt.",
      },
      en: {
        title: "One chord, four places",
        brief: "Write something where the triad voice uses at least three different string sets.",
      },
    },
  },
  {
    id: "pop-progression",
    majorOnly: true,
    order: 5,
    keySlots: 1,
    constraints: (a) => [
      { kind: "key", key: a },
      { kind: "progression", sequence: ["I", "V", "vi", "IV"] },
      { kind: "minBars", count: 8 },
    ],
    text: {
      nl: {
        title: "De vier akkoorden",
        brief: "Bouw een stuk rond I-V-vi-IV, in de toonsoort die je kiest.",
      },
      en: {
        title: "The four chords",
        brief: "Build a piece around I-V-vi-IV, in the key you choose.",
      },
    },
  },
  {
    id: "relative-turn",
    order: 6,
    keySlots: 2,
    constraints: (a, b) => [
      { kind: "key", key: a },
      ...(b ? [{ kind: "modulation" as const, to: b }] : []),
      { kind: "minBars", count: 12 },
    ],
    text: {
      nl: {
        title: "Naar een andere toonsoort",
        brief: "Kies twee toonsoorten en zet één deel van je stuk in de tweede.",
      },
      en: {
        title: "Change key",
        brief: "Pick two keys and put one part of your piece in the second.",
      },
    },
  },
  {
    id: "gear-change",
    order: 7,
    keySlots: 2,
    constraints: (a, b) => [
      { kind: "key", key: a },
      ...(b ? [{ kind: "modulation" as const, to: b }] : []),
      { kind: "minBars", count: 12 },
      { kind: "sections", required: ["chorus"] },
    ],
    text: {
      nl: {
        title: "Truckerskey",
        brief: "Schrijf een refrein in de eerste toonsoort en herhaal het in de tweede, hoger.",
      },
      en: {
        title: "Truck driver's gear change",
        brief: "Write a chorus in the first key and repeat it in the second, higher up.",
      },
    },
  },
];

export function getChallenge(id: string): Challenge | undefined {
  return CHALLENGES.find((c) => c.id === id);
}

/**
 * Challenges die in de studio te doen zijn. Een tweede partij in triads kun je
 * daar nog niet invoeren, dus die challenges staan er voorlopig niet tussen.
 */
export function inStudio(c: Challenge): boolean {
  const probe = c.constraints({ tonic: "C", mode: "major" }, { tonic: "D", mode: "major" });
  return !probe.some((x) => x.kind === "triadLine" || x.kind === "inversions" || x.kind === "stringSets");
}
