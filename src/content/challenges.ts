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
  why: string;
  trick?: string;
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
        why: "Een toonsoort is niet meer dan zeven akkoorden die bij elkaar horen. Zolang je binnen die zeven blijft, klinkt alles samenhangend. Dat is het hele idee. Voel eerst hoe ruim dat al is voor je erbuiten gaat.",
        trick: "In elke majeur-toonsoort is de volgorde altijd majeur-mineur-mineur-majeur-majeur-mineur-verminderd. Onthoud die rij één keer en je kent alle twaalf toonsoorten.",
      },
      en: {
        title: "Verse and chorus",
        brief: "Write a verse and a chorus using only the seven chords of your key.",
        why: "A key is nothing more than seven chords that belong together. As long as you stay inside those seven, everything hangs together. That is the whole idea. Feel how roomy that already is before you step outside it.",
        trick: "In every major key the order is always major-minor-minor-major-major-minor-diminished. Learn that row once and you know all twelve keys.",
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
        why: "Een triad is het akkoord uitgekleed tot z'n drie noten. Zodra je die los van de standaardgrepen kunt spelen, hoef je niet meer akkoorden te spelen maar kies je zelf welke drie noten je wil horen.",
        trick: "Drie noten, vier snarensets, drie omkeringen: dat zijn twaalf plekken voor hetzelfde akkoord. Leer eerst één set door alle drie de omkeringen heen; de rest is dezelfde vorm verschoven.",
      },
      en: {
        title: "A second voice in triads",
        brief: "Add a second voice under your chords that plays the same chords as triads.",
        why: "A triad is the chord stripped back to its three notes. Once you can play those away from the standard shapes, you stop playing chords and start choosing which three notes you want to hear.",
        trick: "Three notes, four string sets, three inversions: that is twelve places for the same chord. Learn one set through all three inversions first; the rest is the same shape moved over.",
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
        why: "Op de V eindigen is het muzikale equivalent van een zin die niet afmaakt. Het dwingt de luisteraar door te luisteren. Dat is waarom coupletten zo vaak zo eindigen en refreinen niet.",
        trick: "Als je niet weet waarom een stuk af klinkt: kijk naar het laatste akkoord. Op I is het een punt, op V een komma.",
      },
      en: {
        title: "Leave the verse hanging",
        brief: "Write a verse that ends on the V and a chorus that ends on the I.",
        why: "Ending on the V is the musical equivalent of a sentence that does not finish. It forces the listener to keep listening. That is why verses so often end that way and choruses do not.",
        trick: "If you cannot tell why something sounds finished, look at the last chord. On I it is a full stop, on V a comma.",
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
        why: "De meeste gitaristen blijven in één positie hangen. Dezelfde progressie op verschillende snarensets spelen laat je de hals zien als één doorlopend veld in plaats van vijf losse blokken.",
        trick: "Als je een set omhoog gaat, blijft de vorm hetzelfde maar verschuift hij. Behalve als de B-snaar erbij komt: dan gaat er één noot een fret omhoog.",
      },
      en: {
        title: "One chord, four places",
        brief: "Write something where the triad voice uses at least three different string sets.",
        why: "Most guitarists stay stuck in one position. Playing the same progression on different string sets lets you see the neck as one continuous field instead of five separate boxes.",
        trick: "Moving up a set keeps the shape but shifts it. Except when the B string joins in: then one note goes up a fret.",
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
        why: "Deze volgorde draagt honderden nummers. Zodra je hem in trappen leert kennen in plaats van in akkoordnamen, hoor je hem overal terug en kun je hem in elke toonsoort spelen.",
        trick: "De vi is de parallelle mineur van de I. Daarom klinkt het derde akkoord alsof de zon even achter een wolk gaat zonder dat je de toonsoort verlaat.",
      },
      en: {
        title: "The four chords",
        brief: "Build a piece around I-V-vi-IV, in the key of your companion.",
        why: "This order carries hundreds of songs. Once you know it as degrees rather than chord names, you hear it everywhere and you can play it in any key.",
        trick: "The vi is the relative minor of the I. That is why the third chord sounds like the sun going behind a cloud without ever leaving the key.",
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
        why: "Twee toonsoorten kunnen exact dezelfde noten hebben en toch anders klinken, omdat het zwaartepunt verschuift. Dit is de goedkoopste manier om een stuk van kleur te laten veranderen zonder één nieuw akkoord te leren.",
        trick: "De parallelle mineur zit altijd drie halve tonen onder de grondtoon. C wordt Am, G wordt Em, D wordt Bm.",
      },
      en: {
        title: "Turn to your shadow",
        brief: "Pick two companions and give one part of your piece the key of the second.",
        why: "Two keys can hold exactly the same notes and still sound different, because the centre of gravity moves. This is the cheapest way to change the colour of a piece without learning a single new chord.",
        trick: "The relative minor always sits three semitones below the tonic. C becomes Am, G becomes Em, D becomes Bm.",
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
        why: "De klassieke sleutelverandering aan het eind van een nummer. Hij werkt omdat er niets verandert behalve de hoogte. Je oor hoort hetzelfde patroon terug, maar gespannener.",
        trick: "Zet er een V van de nieuwe toonsoort tussen en de sprong klinkt gewild in plaats van toevallig.",
      },
      en: {
        title: "Truck driver's gear change",
        brief: "Write a chorus with your first companion and repeat it with the second, higher up.",
        why: "The classic key change at the end of a song. It works because nothing changes except the pitch. Your ear hears the same pattern come back, only more strained.",
        trick: "Put a V of the new key in between and the jump sounds intended rather than accidental.",
      },
    },
  },
];

export function getChallenge(id: string): Challenge | undefined {
  return CHALLENGES.find((c) => c.id === id);
}
