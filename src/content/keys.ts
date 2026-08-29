// De 24 toonsoorten met hun klassieke karakter. De beschrijvingen leunen op
// Christian Schubart, Ideen zu einer Aesthetik der Tonkunst (1806), nog altijd
// de meest geciteerde lijst van toonsoortkarakters. Ze zijn ingekort en
// hertaald, niet letterlijk overgenomen.

import { Key, Mode } from "@/lib/theory";
import { Lang } from "@/i18n/dict";

export type BodyShape = "round" | "tall" | "blocky" | "spiky" | "wisp";
/** Het silhouet bepaalt de verhoudingen; dat is wat je van veraf herkent. */
export type Silhouette = "sprite" | "sage" | "knight" | "wisp" | "beast" | "tower";
export type Face = "round" | "long" | "wide" | "beak";
export type Shoulders = "none" | "pauldrons" | "ruff" | "wings" | "cloak";
export type Lower = "float" | "robe" | "legs" | "tail";
export type Headgear =
  | "none" | "crown" | "hood" | "leaf" | "horns" | "halo" | "tophat" | "flame"
  | "antlers" | "veil" | "mask";
export type EyeStyle = "calm" | "wide" | "closed" | "sharp" | "sleepy";
export type Aura = "none" | "sparkle" | "smoke" | "rain" | "glow" | "petals" | "embers" | "rings";
export type HeldItem = "none" | "sword" | "lantern" | "flower" | "book" | "bell" | "staff" | "chain";

export interface SpiritSpec {
  silhouette: Silhouette;
  face: Face;
  shoulders: Shoulders;
  lower: Lower;
  body: BodyShape;
  head: Headgear;
  eyes: EyeStyle;
  aura: Aura;
  item: HeldItem;
  /** Basiskleur, accentkleur, gloedkleur. */
  colors: [string, string, string];
  /** Vier assen van 0 tot 5, zoals de statbalken in een lobby. */
  stats: { light: number; tension: number; warmth: number; weight: number };
}

export interface KeySpirit {
  id: string;
  key: Key;
  name: Record<Lang, string>;
  epithet: Record<Lang, string>;
  blurb: Record<Lang, string>;
  spec: SpiritSpec;
}

function k(tonic: string, mode: Mode): Key {
  return { tonic, mode };
}

export const KEY_SPIRITS: KeySpirit[] = [
  {
    id: "C-major",
    key: k("C", "major"),
    name: { nl: "Kiem", en: "Sprout" },
    epithet: { nl: "de onschuldige", en: "the innocent" },
    blurb: {
      nl: "Volkomen zuiver. Onschuld, eenvoud, kindertaal. De toonsoort zonder voortekens en zonder bijbedoelingen.",
      en: "Completely pure. Innocence, simplicity, children's talk. The key with no accidentals and no ulterior motives.",
    },
    spec: {
      silhouette: "sprite", face: "round", shoulders: "none", lower: "float",
      body: "round", head: "leaf", eyes: "wide", aura: "sparkle", item: "flower",
      colors: ["#cfe0a8", "#8fae5f", "#f4f0d8"],
      stats: { light: 5, tension: 1, warmth: 4, weight: 1 },
    },
  },
  {
    id: "C-minor",
    key: k("C", "minor"),
    name: { nl: "Zucht", en: "Sigh" },
    epithet: { nl: "de liefdesklacht", en: "the lovelorn" },
    blurb: {
      nl: "Een liefdesverklaring en tegelijk de klacht om liefde die niet beantwoord wordt. Al het smachten zit hier.",
      en: "A declaration of love and at the same time the lament of unhappy love. All the longing lives here.",
    },
    spec: {
      silhouette: "sage", face: "long", shoulders: "cloak", lower: "robe",
      body: "tall", head: "hood", eyes: "sleepy", aura: "smoke", item: "flower",
      colors: ["#9aa3bd", "#5b6383", "#d8c8e4"],
      stats: { light: 2, tension: 3, warmth: 3, weight: 3 },
    },
  },
  {
    id: "Db-major",
    key: k("Db", "major"),
    name: { nl: "Grijns", en: "Smirk" },
    epithet: { nl: "de scheve", en: "the sidelong" },
    blurb: {
      nl: "Een schuine toonsoort die overloopt in verdriet en verrukking. Hij kan niet lachen, maar wel glimlachen.",
      en: "A leering key that slides into grief and rapture. It cannot laugh, but it can smile.",
    },
    spec: {
      silhouette: "wisp", face: "wide", shoulders: "ruff", lower: "tail",
      body: "wisp", head: "tophat", eyes: "sharp", aura: "rings", item: "none",
      colors: ["#c4a6c9", "#7d5f8f", "#f0d9b5"],
      stats: { light: 3, tension: 3, warmth: 2, weight: 2 },
    },
  },
  {
    id: "C#-minor",
    key: k("C#", "minor"),
    name: { nl: "Boetvaardig", en: "Penitent" },
    epithet: { nl: "de biechteling", en: "the confessor" },
    blurb: {
      nl: "Berouwvolle klaagzang, een vertrouwelijk gesprek met God, en de zuchten van vriendschap die tekortschoot.",
      en: "Penitential lament, an intimate conversation with God, and the sighs of friendship that fell short.",
    },
    spec: {
      silhouette: "sage", face: "long", shoulders: "cloak", lower: "robe",
      body: "tall", head: "veil", eyes: "closed", aura: "glow", item: "book",
      colors: ["#8e93b0", "#4a4e6b", "#cbd3e8"],
      stats: { light: 2, tension: 3, warmth: 2, weight: 4 },
    },
  },
  {
    id: "D-major",
    key: k("D", "major"),
    name: { nl: "Triomf", en: "Triumph" },
    epithet: { nl: "de zegevierende", en: "the victorious" },
    blurb: {
      nl: "De toonsoort van halleluja's, strijdkreten en overwinningsvreugde. Marsen en feestliederen staan hier.",
      en: "The key of hallelujahs, war cries and victory rejoicing. Marches and holiday songs live here.",
    },
    spec: {
      silhouette: "knight", face: "wide", shoulders: "pauldrons", lower: "legs",
      body: "blocky", head: "crown", eyes: "sharp", aura: "sparkle", item: "sword",
      colors: ["#e8c86a", "#b98a2e", "#fff2c8"],
      stats: { light: 5, tension: 3, warmth: 4, weight: 3 },
    },
  },
  {
    id: "D-minor",
    key: k("D", "minor"),
    name: { nl: "Peins", en: "Brood" },
    epithet: { nl: "de zwaarmoedige", en: "the melancholy" },
    blurb: {
      nl: "Zwaarmoedig en in zichzelf gekeerd. De toonsoort waarin gepieker blijft rondgaan zonder ergens uit te komen.",
      en: "Melancholy and turned inward. The key where brooding keeps circling without arriving anywhere.",
    },
    spec: {
      silhouette: "sprite", face: "round", shoulders: "cloak", lower: "robe",
      body: "round", head: "hood", eyes: "sleepy", aura: "rain", item: "none",
      colors: ["#8fa2a8", "#4f6268", "#c9dde2"],
      stats: { light: 2, tension: 3, warmth: 2, weight: 4 },
    },
  },
  {
    id: "Eb-major",
    key: k("Eb", "major"),
    name: { nl: "Toewijding", en: "Devotion" },
    epithet: { nl: "de trouwe", en: "the devoted" },
    blurb: {
      nl: "De toonsoort van liefde en toewijding, van het vertrouwelijke gesprek. Drie mollen, drie zachte stappen.",
      en: "The key of love and devotion, of intimate conversation. Three flats, three gentle steps.",
    },
    spec: {
      silhouette: "sage", face: "round", shoulders: "wings", lower: "robe",
      body: "round", head: "halo", eyes: "calm", aura: "glow", item: "lantern",
      colors: ["#e3c9a8", "#b3865c", "#ffeccd"],
      stats: { light: 4, tension: 1, warmth: 5, weight: 2 },
    },
  },
  {
    id: "Eb-minor",
    key: k("Eb", "minor"),
    name: { nl: "Schim", en: "Wraith" },
    epithet: { nl: "de spookachtige", en: "the ghostly" },
    blurb: {
      nl: "De diepste benauwdheid en zwartste zwaarmoedigheid. Als geesten konden spreken, spraken ze in deze toonsoort.",
      en: "The deepest distress and blackest gloom. If ghosts could speak, they would speak in this key.",
    },
    spec: {
      silhouette: "wisp", face: "long", shoulders: "none", lower: "tail",
      body: "wisp", head: "mask", eyes: "wide", aura: "smoke", item: "none",
      colors: ["#6e6a80", "#2f2c3d", "#a99fc4"],
      stats: { light: 1, tension: 5, warmth: 1, weight: 5 },
    },
  },
  {
    id: "E-major",
    key: k("E", "major"),
    name: { nl: "Jubel", en: "Cheer" },
    epithet: { nl: "de uitgelaten", en: "the exuberant" },
    blurb: {
      nl: "Luide vreugdekreten en lachend plezier, al is het genot nog niet helemaal compleet.",
      en: "Loud shouts of joy and laughing pleasure, though the delight is not yet complete.",
    },
    spec: {
      silhouette: "beast", face: "wide", shoulders: "none", lower: "legs",
      body: "spiky", head: "flame", eyes: "wide", aura: "embers", item: "bell",
      colors: ["#f2b45c", "#d07a2a", "#ffe6b0"],
      stats: { light: 5, tension: 3, warmth: 4, weight: 2 },
    },
  },
  {
    id: "E-minor",
    key: k("E", "minor"),
    name: { nl: "Fluister", en: "Whisper" },
    epithet: { nl: "de hoopvolle", en: "the hopeful" },
    blurb: {
      nl: "Een naïeve liefdesverklaring, klagen zonder mopperen. Deze toonsoort kijkt uit naar het geluk van C majeur.",
      en: "A naive declaration of love, lament without grumbling. This key looks ahead to the happiness of C major.",
    },
    spec: {
      silhouette: "sprite", face: "long", shoulders: "none", lower: "float",
      body: "tall", head: "leaf", eyes: "calm", aura: "petals", item: "flower",
      colors: ["#a7bfa5", "#5f7d63", "#dcebd6"],
      stats: { light: 3, tension: 2, warmth: 4, weight: 2 },
    },
  },
  {
    id: "F-major",
    key: k("F", "major"),
    name: { nl: "Rust", en: "Calm" },
    epithet: { nl: "de inschikkelijke", en: "the obliging" },
    blurb: {
      nl: "Inschikkelijkheid en kalmte. Niets wordt geforceerd; alles krijgt de tijd die het nodig heeft.",
      en: "Complaisance and calm. Nothing is forced; everything gets the time it needs.",
    },
    spec: {
      silhouette: "sprite", face: "wide", shoulders: "ruff", lower: "legs",
      body: "round", head: "none", eyes: "calm", aura: "none", item: "book",
      colors: ["#cdd9bd", "#7f9270", "#f2f3e0"],
      stats: { light: 4, tension: 1, warmth: 4, weight: 2 },
    },
  },
  {
    id: "F-minor",
    key: k("F", "minor"),
    name: { nl: "Rouw", en: "Mourning" },
    epithet: { nl: "de bedroefde", en: "the grieving" },
    blurb: {
      nl: "Diepe neerslachtigheid en grafklacht. Het zwaarste dat er is, zonder uitweg naar boven.",
      en: "Deep depression and funeral lament. The heaviest there is, with no way back up.",
    },
    spec: {
      silhouette: "tower", face: "long", shoulders: "cloak", lower: "robe",
      body: "blocky", head: "veil", eyes: "closed", aura: "rain", item: "chain",
      colors: ["#7b7784", "#3b3844", "#b0aabb"],
      stats: { light: 1, tension: 4, warmth: 1, weight: 5 },
    },
  },
  {
    id: "F#-major",
    key: k("F#", "major"),
    name: { nl: "Overwinning", en: "Breakthrough" },
    epithet: { nl: "de doorbijter", en: "the persistent" },
    blurb: {
      nl: "Triomf over de moeilijkheid. De vrije zucht van opluchting van een ziel die gevochten heeft en gewonnen.",
      en: "Triumph over difficulty. The free sigh of relief from a soul that fought hard and finally won.",
    },
    spec: {
      silhouette: "knight", face: "long", shoulders: "pauldrons", lower: "legs",
      body: "spiky", head: "crown", eyes: "sharp", aura: "glow", item: "sword",
      colors: ["#9fc6d8", "#4d7f9c", "#e2f2fb"],
      stats: { light: 4, tension: 4, warmth: 3, weight: 3 },
    },
  },
  {
    id: "F#-minor",
    key: k("F#", "minor"),
    name: { nl: "Trek", en: "Tug" },
    epithet: { nl: "de knagende", en: "the gnawing" },
    blurb: {
      nl: "Een sombere toonsoort die aan de hartstocht trekt zoals een hond aan een jaskraag.",
      en: "A gloomy key that tugs at passion the way a dog tugs at a coat.",
    },
    spec: {
      silhouette: "beast", face: "beak", shoulders: "none", lower: "legs",
      body: "spiky", head: "antlers", eyes: "sharp", aura: "smoke", item: "none",
      colors: ["#7f8ba0", "#3f4859", "#b6c3d8"],
      stats: { light: 2, tension: 5, warmth: 2, weight: 4 },
    },
  },
  {
    id: "G-major",
    key: k("G", "major"),
    name: { nl: "Weide", en: "Meadow" },
    epithet: { nl: "de landelijke", en: "the rustic" },
    blurb: {
      nl: "Landelijk en tevreden. Kalme hartstocht, dankbaarheid voor vriendschap en trouwe liefde.",
      en: "Rustic and content. Calm passion, gratitude for true friendship and faithful love.",
    },
    spec: {
      silhouette: "sprite", face: "round", shoulders: "none", lower: "legs",
      body: "round", head: "leaf", eyes: "calm", aura: "petals", item: "flower",
      colors: ["#bcd08a", "#7a9445", "#eef3d4"],
      stats: { light: 4, tension: 1, warmth: 5, weight: 2 },
    },
  },
  {
    id: "G-minor",
    key: k("G", "minor"),
    name: { nl: "Wrevel", en: "Grumble" },
    epithet: { nl: "de ontevredene", en: "the discontent" },
    blurb: {
      nl: "Onbehagen en wrevel, tandenknarsend ongemak. Iets zit dwars en het gaat niet weg.",
      en: "Discontent and unease, ill-tempered gnashing. Something is wrong and it does not go away.",
    },
    spec: {
      silhouette: "beast", face: "wide", shoulders: "pauldrons", lower: "legs",
      body: "blocky", head: "antlers", eyes: "sharp", aura: "smoke", item: "none",
      colors: ["#9b8f7d", "#5c5245", "#cdbfa9"],
      stats: { light: 2, tension: 4, warmth: 2, weight: 4 },
    },
  },
  {
    id: "Ab-major",
    key: k("Ab", "major"),
    name: { nl: "Eeuwig", en: "Eternal" },
    epithet: { nl: "de tijdloze", en: "the timeless" },
    blurb: {
      nl: "De toonsoort van het graf en de eeuwigheid. Plechtig, ver weg, en niet bang.",
      en: "The key of the grave and of eternity. Solemn, distant, and unafraid.",
    },
    spec: {
      silhouette: "tower", face: "long", shoulders: "wings", lower: "robe",
      body: "tall", head: "halo", eyes: "closed", aura: "glow", item: "staff",
      colors: ["#b9b1c9", "#6a6183", "#e6e0f2"],
      stats: { light: 3, tension: 2, warmth: 2, weight: 5 },
    },
  },
  {
    id: "Ab-minor",
    key: k("Ab", "minor"),
    name: { nl: "Beklemming", en: "Clench" },
    epithet: { nl: "de benauwde", en: "the stifled" },
    blurb: {
      nl: "Een mopperaar. Het hart wordt samengeknepen tot het bijna stikt; klaagzang die geen lucht krijgt.",
      en: "A grumbler. The heart squeezed almost to suffocation; a lament that cannot catch its breath.",
    },
    spec: {
      silhouette: "tower", face: "wide", shoulders: "cloak", lower: "robe",
      body: "blocky", head: "mask", eyes: "closed", aura: "smoke", item: "chain",
      colors: ["#75707f", "#37333f", "#a49cb2"],
      stats: { light: 1, tension: 5, warmth: 1, weight: 5 },
    },
  },
  {
    id: "A-major",
    key: k("A", "major"),
    name: { nl: "Weerzien", en: "Reunion" },
    epithet: { nl: "de verliefde", en: "the smitten" },
    blurb: {
      nl: "Onschuldige liefdesverklaringen, tevredenheid, en de hoop je liefste terug te zien. Jeugdige opgewektheid.",
      en: "Innocent declarations of love, contentment, and the hope of seeing your beloved again. Youthful cheer.",
    },
    spec: {
      silhouette: "sprite", face: "round", shoulders: "wings", lower: "float",
      body: "round", head: "flame", eyes: "wide", aura: "petals", item: "bell",
      colors: ["#f0c0c4", "#c9737e", "#ffe4e6"],
      stats: { light: 5, tension: 2, warmth: 5, weight: 1 },
    },
  },
  {
    id: "A-minor",
    key: k("A", "minor"),
    name: { nl: "Zacht", en: "Tender" },
    epithet: { nl: "de zachtmoedige", en: "the gentle" },
    blurb: {
      nl: "Vroom en zacht van karakter. Dezelfde noten als C majeur, maar het zwaartepunt ligt anders.",
      en: "Pious and gentle in character. The same notes as C major, but the centre of gravity has moved.",
    },
    spec: {
      silhouette: "sage", face: "round", shoulders: "ruff", lower: "robe",
      body: "round", head: "hood", eyes: "calm", aura: "glow", item: "flower",
      colors: ["#c3b7cf", "#7b6c92", "#eee6f5"],
      stats: { light: 3, tension: 2, warmth: 4, weight: 2 },
    },
  },
  {
    id: "Bb-major",
    key: k("Bb", "major"),
    name: { nl: "Uitzicht", en: "Prospect" },
    epithet: { nl: "de hoopvolle", en: "the aspiring" },
    blurb: {
      nl: "Vrolijke liefde, een zuiver geweten, hoop en het verlangen naar een betere wereld.",
      en: "Cheerful love, a clear conscience, hope and the longing for a better world.",
    },
    spec: {
      silhouette: "sage", face: "long", shoulders: "wings", lower: "float",
      body: "tall", head: "halo", eyes: "calm", aura: "sparkle", item: "staff",
      colors: ["#bcd6e0", "#68929f", "#e9f6fa"],
      stats: { light: 4, tension: 1, warmth: 4, weight: 2 },
    },
  },
  {
    id: "Bb-minor",
    key: k("Bb", "minor"),
    name: { nl: "Nacht", en: "Night" },
    epithet: { nl: "de spottende", en: "the mocking" },
    blurb: {
      nl: "De nacht, en een spot die niet vriendelijk is. Alles wat overdag niet gezegd wordt.",
      en: "The night, and a mockery that is not kind. Everything that goes unsaid in daylight.",
    },
    spec: {
      silhouette: "wisp", face: "wide", shoulders: "ruff", lower: "tail",
      body: "wisp", head: "tophat", eyes: "sharp", aura: "smoke", item: "none",
      colors: ["#5f6478", "#292d3c", "#9aa1bb"],
      stats: { light: 1, tension: 5, warmth: 1, weight: 4 },
    },
  },
  {
    id: "B-major",
    key: k("B", "major"),
    name: { nl: "Woede", en: "Fury" },
    epithet: { nl: "de felle", en: "the fierce" },
    blurb: {
      nl: "Sterk gekleurd, met wilde hartstochten: woede, jaloezie, razernij. Vijf kruisen en geen rem.",
      en: "Strongly coloured, with wild passions: anger, jealousy, rage. Five sharps and no brakes.",
    },
    spec: {
      silhouette: "knight", face: "beak", shoulders: "pauldrons", lower: "legs",
      body: "spiky", head: "horns", eyes: "sharp", aura: "embers", item: "sword",
      colors: ["#d97a5f", "#9c3d2c", "#ffd0b8"],
      stats: { light: 4, tension: 5, warmth: 3, weight: 3 },
    },
  },
  {
    id: "B-minor",
    key: k("B", "minor"),
    name: { nl: "Geduld", en: "Patience" },
    epithet: { nl: "de berustende", en: "the resigned" },
    blurb: {
      nl: "Geduld, en het rustig afwachten van je lot. Schikken in wat komt zonder erover te klagen.",
      en: "Patience, and calmly awaiting your fate. Accepting what comes without complaining about it.",
    },
    spec: {
      silhouette: "tower", face: "long", shoulders: "none", lower: "robe",
      body: "tall", head: "veil", eyes: "closed", aura: "rain", item: "book",
      colors: ["#93a4ae", "#53666f", "#d3e2e8"],
      stats: { light: 2, tension: 2, warmth: 3, weight: 4 },
    },
  },
];

export function spiritFor(key: Key): KeySpirit {
  const id = `${key.tonic}-${key.mode}`;
  return (
    KEY_SPIRITS.find((s) => s.id === id) ??
    KEY_SPIRITS.find((s) => s.key.tonic === key.tonic) ??
    KEY_SPIRITS[0]
  );
}

export function spiritById(id: string): KeySpirit | undefined {
  return KEY_SPIRITS.find((s) => s.id === id);
}
