// Quests zijn sjablonen, geen vaste toonsoorten. Je kiest zelf met welk
// karakter je een quest doet; de beperkingen worden om die keuze heen gebouwd.
// Bij transponeer-quests kies je er twee, en dan is de tweede het doel.

import { Constraint } from "@/lib/constraints";
import { Key } from "@/lib/theory";
import { Lang } from "@/i18n/dict";

export type Motion = "idle" | "bounce" | "spin" | "sway" | "rise" | "march" | "brood";

export interface QuestText {
  title: string;
  brief: string;
}

export interface Challenge {
  id: string;
  order: number;
  motion: Motion;
  /** Eén metgezel, of twee als de quest van de ene naar de andere toonsoort gaat. */
  keySlots: 1 | 2;
  /** De beperkingen, gebouwd om de gekozen toonsoort(en) heen. */
  constraints: (a: Key, b?: Key) => Constraint[];
  text: Record<Lang, QuestText>;
}

export const CHALLENGES: Challenge[] = [
  {
    id: "verse-chorus",
    order: 1,
    motion: "bounce",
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
    motion: "spin",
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
    order: 3,
    motion: "sway",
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
    motion: "spin",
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
    order: 5,
    motion: "march",
    keySlots: 1,
    constraints: (a) => [
      { kind: "key", key: a },
      { kind: "progression", sequence: ["I", "V", "vi", "IV"] },
      { kind: "minBars", count: 8 },
    ],
    text: {
      nl: {
        title: "De vier akkoorden",
        brief: "Bouw een stuk rond I-V-vi-IV, in de toonsoort van je metgezel.",
      },
      en: {
        title: "The four chords",
        brief: "Build a piece around I-V-vi-IV, in the key of your companion.",
      },
    },
  },
  {
    id: "relative-turn",
    order: 6,
    motion: "brood",
    keySlots: 2,
    constraints: (a, b) => [
      { kind: "key", key: a },
      ...(b ? [{ kind: "modulation" as const, to: b }] : []),
      { kind: "minBars", count: 12 },
    ],
    text: {
      nl: {
        title: "Draai naar je schaduw",
        brief: "Kies twee metgezellen en geef één deel van je stuk de toonsoort van de tweede.",
      },
      en: {
        title: "Turn to your shadow",
        brief: "Pick two companions and give one part of your piece the key of the second.",
      },
    },
  },
  {
    id: "gear-change",
    order: 7,
    motion: "rise",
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
        brief: "Schrijf een refrein met je eerste metgezel en herhaal het bij de tweede, hoger.",
      },
      en: {
        title: "Truck driver's gear change",
        brief: "Write a chorus with your first companion and repeat it with the second, higher up.",
      },
    },
  },
];

export function getChallenge(id: string): Challenge | undefined {
  return CHALLENGES.find((c) => c.id === id);
}
