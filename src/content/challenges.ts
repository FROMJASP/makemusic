// De ladder. Elke quest is een set constraints; de constraints zijn de les.
// Bewust open: je mag er zoveel stukken onder maken als je wil, niks wordt beoordeeld.

import { Constraint } from "@/lib/constraints";
import { Key } from "@/lib/theory";
import { Lang } from "@/i18n/dict";
import { CharacterName } from "@/components/Character";

export interface QuestText {
  title: string;
  brief: string;
  why: string;
  trick?: string;
}

export interface Challenge {
  id: string;
  order: number;
  character: CharacterName;
  defaultKey: Key;
  constraints: Constraint[];
  text: Record<Lang, QuestText>;
}

const C: Key = { tonic: "C", mode: "major" };
const D: Key = { tonic: "D", mode: "major" };
const G: Key = { tonic: "G", mode: "major" };
const A: Key = { tonic: "A", mode: "major" };
const Am: Key = { tonic: "A", mode: "minor" };
const Eb: Key = { tonic: "Eb", mode: "major" };

export const CHALLENGES: Challenge[] = [
  {
    id: "c-major-first",
    order: 1,
    character: "bloom",
    defaultKey: C,
    constraints: [
      { kind: "key", key: C },
      { kind: "sections", required: ["verse", "chorus"] },
      { kind: "minBars", count: 8 },
      { kind: "diatonicOnly" },
    ],
    text: {
      nl: {
        title: "Couplet + refrein in C",
        brief: "Schrijf een couplet en een refrein, alleen met akkoorden uit C majeur.",
        why: "Een toonsoort is niet meer dan zeven akkoorden die bij elkaar horen. Zolang je binnen die zeven blijft, klinkt alles samenhangend. Dat is het hele idee. Voel eerst hoe ruim dat al is voor je erbuiten gaat.",
        trick: "In elke majeur-toonsoort is de volgorde altijd majeur-mineur-mineur-majeur-majeur-mineur-verminderd. Onthoud die rij één keer en je kent alle twaalf toonsoorten.",
      },
      en: {
        title: "Verse and chorus in C",
        brief: "Write a verse and a chorus using only chords from C major.",
        why: "A key is nothing more than seven chords that belong together. As long as you stay inside those seven, everything hangs together. That is the whole idea. Feel how roomy that already is before you step outside it.",
        trick: "In every major key the order is always major-minor-minor-major-major-minor-diminished. Learn that row once and you know all twelve keys.",
      },
    },
  },
  {
    id: "c-major-triads",
    order: 2,
    character: "sprout",
    defaultKey: C,
    constraints: [
      { kind: "key", key: C },
      { kind: "minBars", count: 8 },
      { kind: "triadLine", minBars: 8 },
      { kind: "inversions", min: 2 },
    ],
    text: {
      nl: {
        title: "Tweede partij in triads",
        brief: "Neem je stuk in C en zet er een tweede partij onder die dezelfde akkoorden als triads speelt.",
        why: "Een triad is het akkoord uitgekleed tot z'n drie noten. Zodra je die los van de standaardgrepen kunt spelen, hoef je niet meer 'akkoorden' te spelen maar kies je zelf welke drie noten je wil horen.",
        trick: "Drie noten, vier snarensets, drie omkeringen: dat zijn twaalf plekken voor hetzelfde akkoord. Leer eerst één set door alle drie de omkeringen heen; de rest is dezelfde vorm verschoven.",
      },
      en: {
        title: "A second voice in triads",
        brief: "Take your piece in C and add a second voice that plays the same chords as triads.",
        why: "A triad is the chord stripped back to its three notes. Once you can play those away from the standard shapes, you stop playing chords and start choosing which three notes you want to hear.",
        trick: "Three notes, four string sets, three inversions: that is twelve places for the same chord. Learn one set through all three inversions first; the rest is the same shape moved over.",
      },
    },
  },
  {
    id: "d-major-same",
    order: 3,
    character: "compass",
    defaultKey: D,
    constraints: [
      { kind: "key", key: D },
      { kind: "sections", required: ["verse", "chorus"] },
      { kind: "minBars", count: 8 },
      { kind: "diatonicOnly" },
    ],
    text: {
      nl: {
        title: "Hetzelfde, maar in D",
        brief: "Schrijf opnieuw een couplet en refrein, nu in D majeur. Mag een nieuw stuk zijn.",
        why: "Dit is de opdracht die het kwartje laat vallen: dezelfde trappen, andere akkoorden. Zodra je merkt dat I-V-vi-IV in D precies zo klinkt als in C, denk je niet meer in akkoordnamen maar in functies.",
        trick: "Tel niet uit vanaf de noot. Onthoud dat de I, IV en V altijd de majeur-akkoorden zijn en de ii, iii en vi de mineur, dan heb je in elke toonsoort meteen je zes bruikbare akkoorden.",
      },
      en: {
        title: "The same, but in D",
        brief: "Write another verse and chorus, this time in D major. A new piece is fine.",
        why: "This is the assignment where it clicks: same degrees, different chords. The moment you notice that I-V-vi-IV in D sounds exactly like it does in C, you stop thinking in chord names and start thinking in functions.",
        trick: "Do not count up from the note. Remember that I, IV and V are always the major chords and ii, iii and vi the minor ones, and you have your six usable chords in any key straight away.",
      },
    },
  },
  {
    id: "cadence-half",
    order: 4,
    character: "lantern",
    defaultKey: G,
    constraints: [
      { kind: "key", key: G },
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
    id: "triads-across-neck",
    order: 5,
    character: "vine",
    defaultKey: A,
    constraints: [
      { kind: "key", key: A },
      { kind: "minBars", count: 8 },
      { kind: "triadLine", minBars: 8 },
      { kind: "stringSets", min: 3 },
      { kind: "inversions", min: 3 },
    ],
    text: {
      nl: {
        title: "Eén akkoord, vier plekken",
        brief: "Schrijf iets in A waarbij de triad-partij minstens drie verschillende snarensets gebruikt.",
        why: "De meeste gitaristen blijven in één positie hangen. Dezelfde progressie op verschillende snarensets spelen laat je de hals zien als één doorlopend veld in plaats van vijf losse blokken.",
        trick: "Als je een set omhoog gaat, blijft de vorm hetzelfde maar verschuift hij. Behalve als de B-snaar erbij komt: dan gaat er één noot een fret omhoog.",
      },
      en: {
        title: "One chord, four places",
        brief: "Write something in A where the triad voice uses at least three different string sets.",
        why: "Most guitarists stay stuck in one position. Playing the same progression on different string sets lets you see the neck as one continuous field instead of five separate boxes.",
        trick: "Moving up a set keeps the shape but shifts it. Except when the B string joins in: then one note goes up a fret.",
      },
    },
  },
  {
    id: "relative-minor",
    order: 6,
    character: "moon",
    defaultKey: C,
    constraints: [
      { kind: "key", key: C },
      { kind: "modulation", to: Am },
      { kind: "minBars", count: 12 },
    ],
    text: {
      nl: {
        title: "Draai naar de parallelle mineur",
        brief: "Schrijf een stuk in C met een deel dat in A mineur staat.",
        why: "C majeur en A mineur hebben exact dezelfde noten, alleen een ander zwaartepunt. Dit is de goedkoopste manier om een stuk van kleur te laten veranderen zonder één nieuw akkoord te leren.",
        trick: "De parallelle mineur zit altijd drie halve tonen onder de grondtoon. C wordt Am, G wordt Em, D wordt Bm.",
      },
      en: {
        title: "Turn to the relative minor",
        brief: "Write a piece in C with a part that sits in A minor.",
        why: "C major and A minor have exactly the same notes, only a different centre of gravity. This is the cheapest way to change the colour of a piece without learning a single new chord.",
        trick: "The relative minor always sits three semitones below the tonic. C becomes Am, G becomes Em, D becomes Bm.",
      },
    },
  },
  {
    id: "modulate-up",
    order: 7,
    character: "bird",
    defaultKey: D,
    constraints: [
      { kind: "key", key: D },
      { kind: "modulation", to: Eb },
      { kind: "minBars", count: 12 },
    ],
    text: {
      nl: {
        title: "Truckerskey",
        brief: "Schrijf een refrein in D en herhaal het een hele toon hoger, in Eb.",
        why: "De klassieke sleutelverandering aan het eind van een nummer. Hij werkt omdat er niets verandert behalve de hoogte. Je oor hoort hetzelfde patroon terug, maar gespannener.",
        trick: "Zet er een V van de nieuwe toonsoort tussen (hier Bb7) en de sprong klinkt gewild in plaats van toevallig.",
      },
      en: {
        title: "Truck driver's gear change",
        brief: "Write a chorus in D and repeat it a whole tone higher, in Eb.",
        why: "The classic key change at the end of a song. It works because nothing changes except the pitch. Your ear hears the same pattern come back, only more strained.",
        trick: "Put a V of the new key in between (Bb7 here) and the jump sounds intended rather than accidental.",
      },
    },
  },
];

export function getChallenge(id: string): Challenge | undefined {
  return CHALLENGES.find((c) => c.id === id);
}
