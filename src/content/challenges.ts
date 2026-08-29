// De ladder. Elke challenge is een set constraints; de constraints zijn de les.
// Bewust open: je mag er zoveel songs onder maken als je wil, niks wordt beoordeeld.

import { Constraint } from "@/lib/constraints";
import { Key } from "@/lib/theory";
import { GlyphName } from "@/components/Glyph";

export interface Challenge {
  id: string;
  order: number;
  icon: GlyphName;
  title: string;
  /** Wat je gaat doen, in één zin. */
  brief: string;
  /** Waarom deze opdracht bestaat, dit is de eigenlijke theorieles. */
  why: string;
  /** Een concrete truc of denkwijze om het te onthouden. */
  trick?: string;
  defaultKey: Key;
  constraints: Constraint[];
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
    icon: "note",
    order: 1,
    title: "Couplet + refrein in C",
    brief: "Schrijf een couplet en een refrein, alleen met akkoorden uit C majeur.",
    why: "Een toonsoort is niet meer dan zeven akkoorden die bij elkaar horen. Zolang je binnen die zeven blijft, klinkt alles samenhangend. Dat is het hele idee. Voel eerst hoe ruim dat al is voor je erbuiten gaat.",
    trick: "In elke majeur-toonsoort is de volgorde altijd majeur-mineur-mineur-majeur-majeur-mineur-verminderd. Onthoud die rij één keer en je kent alle twaalf toonsoorten.",
    defaultKey: C,
    constraints: [
      { kind: "key", key: C },
      { kind: "sections", required: ["Couplet", "Refrein"] },
      { kind: "minBars", count: 8 },
      { kind: "diatonicOnly" },
    ],
  },
  {
    id: "c-major-triads",
    icon: "triad",
    order: 2,
    title: "Tweede partij in triads",
    brief: "Neem je song in C en zet er een tweede partij onder die dezelfde akkoorden als triads speelt.",
    why: "Een triad is het akkoord uitgekleed tot z'n drie noten. Zodra je die los van de standaardgrepen kunt spelen, hoef je niet meer 'akkoorden' te spelen maar kies je zelf welke drie noten je wil horen.",
    trick: "Drie noten, vier snarensets, drie omkeringen: dat zijn twaalf plekken voor hetzelfde akkoord. Leer eerst één set door alle drie de omkeringen heen; de rest is dezelfde vorm verschoven.",
    defaultKey: C,
    constraints: [
      { kind: "key", key: C },
      { kind: "minBars", count: 8 },
      { kind: "triadLine", minBars: 8 },
      { kind: "inversions", min: 2 },
    ],
  },
  {
    id: "d-major-same",
    icon: "keys",
    order: 3,
    title: "Hetzelfde, maar in D",
    brief: "Schrijf opnieuw een couplet + refrein, nu in D majeur. Mag een nieuw liedje zijn.",
    why: "Dit is de opdracht die het kwartje laat vallen: dezelfde trappen, andere akkoorden. Zodra je merkt dat I–V–vi–IV in D precies zo klinkt als in C, denk je niet meer in akkoordnamen maar in functies.",
    trick: "Tel niet uit vanaf de noot. Onthoud dat de I, IV en V altijd de majeur-akkoorden zijn en de ii, iii en vi de mineur, dan heb je in elke toonsoort meteen je zes bruikbare akkoorden.",
    defaultKey: D,
    constraints: [
      { kind: "key", key: D },
      { kind: "sections", required: ["Couplet", "Refrein"] },
      { kind: "minBars", count: 8 },
      { kind: "diatonicOnly" },
    ],
  },
  {
    id: "cadence-half",
    icon: "cadence",
    order: 4,
    title: "Laat het couplet hangen",
    brief: "Schrijf een couplet dat op de V eindigt en een refrein dat op de I eindigt.",
    why: "Op de V eindigen is het muzikale equivalent van een zin die niet afmaakt. Het dwingt de luisteraar door te luisteren. Dat is waarom coupletten zo vaak zo eindigen en refreinen niet.",
    trick: "Als je niet weet waarom een stuk 'af' klinkt: kijk naar het laatste akkoord. Op I is het een punt, op V een komma.",
    defaultKey: G,
    constraints: [
      { kind: "key", key: G },
      { kind: "sections", required: ["Couplet", "Refrein"] },
      { kind: "endsOn", numeral: "V", section: "Couplet" },
      { kind: "endsOn", numeral: "I", section: "Refrein" },
    ],
  },
  {
    id: "triads-across-neck",
    icon: "neck",
    order: 5,
    title: "Eén akkoord, vier plekken",
    brief: "Schrijf iets in A waarbij de triad-partij minstens drie verschillende snarensets gebruikt.",
    why: "De meeste gitaristen blijven in één positie hangen. Dezelfde progressie op verschillende snarensets spelen laat je de hals zien als één doorlopend veld in plaats van vijf losse blokken.",
    trick: "Als je een set omhoog gaat, blijft de vorm hetzelfde maar verschuift hij. Behalve als de B-snaar erbij komt: dan gaat er één noot een fret omhoog.",
    defaultKey: A,
    constraints: [
      { kind: "key", key: A },
      { kind: "minBars", count: 8 },
      { kind: "triadLine", minBars: 8 },
      { kind: "stringSets", min: 3 },
      { kind: "inversions", min: 3 },
    ],
  },
  {
    id: "relative-minor",
    icon: "moon",
    order: 6,
    title: "Draai naar de parallelle mineur",
    brief: "Schrijf een song in C met een sectie die in A mineur staat.",
    why: "C majeur en A mineur hebben exact dezelfde noten, alleen een ander zwaartepunt. Dit is de goedkoopste manier om een song van kleur te laten veranderen zonder één nieuw akkoord te leren.",
    trick: "De parallelle mineur zit altijd drie halve tonen onder de grondtoon. C → Am, G → Em, D → Bm.",
    defaultKey: C,
    constraints: [
      { kind: "key", key: C },
      { kind: "modulation", to: Am },
      { kind: "minBars", count: 12 },
    ],
  },
  {
    id: "modulate-up",
    icon: "stairs",
    order: 7,
    title: "Truckerskey",
    brief: "Schrijf een refrein in D en herhaal het een hele toon hoger, in Eb.",
    why: "De klassieke sleutelverandering aan het eind van een nummer. Hij werkt omdat er niets verandert behalve de hoogte. Je oor hoort hetzelfde patroon terug, maar gespannener.",
    trick: "Zet er een V van de nieuwe toonsoort tussen (hier Bb7) en de sprong klinkt gewild in plaats van toevallig.",
    defaultKey: D,
    constraints: [
      { kind: "key", key: D },
      { kind: "modulation", to: Eb },
      { kind: "minBars", count: 12 },
    ],
  },
];

export function getChallenge(id: string): Challenge | undefined {
  return CHALLENGES.find((c) => c.id === id);
}
