// De 24 toonsoorten met hun klassieke karakter. De beschrijvingen leunen op
// Christian Schubart, Ideen zu einer Aesthetik der Tonkunst (1806), nog altijd
// de meest geciteerde lijst van toonsoortkarakters. Ze zijn ingekort en
// hertaald, niet letterlijk overgenomen.

import { Key, Mode } from "@/lib/theory";
import { Lang } from "@/i18n/dict";

/** Het silhouet bepaalt de verhoudingen; dat is wat je van veraf herkent. */
export type Silhouette = "sprite" | "sage" | "knight" | "wisp" | "beast" | "tower";
export type Face = "round" | "long" | "wide" | "beak";
export type Shoulders = "none" | "pauldrons" | "ruff" | "wings" | "cloak";
export type Lower = "float" | "robe" | "legs" | "tail";
export type Headgear =
  | "none" | "crown" | "hood" | "leaf" | "horns" | "halo" | "tophat" | "flame"
  | "antlers" | "veil" | "mask" | "straw" | "crest";
export type EyeStyle = "calm" | "wide" | "closed" | "sharp" | "sleepy";
export type Aura = "none" | "sparkle" | "smoke" | "rain" | "glow" | "petals" | "embers" | "rings";
export type HeldItem = "none" | "sword" | "lantern" | "flower" | "book" | "bell" | "staff" | "chain" | "kite" | "hourglass";

export interface SpiritSpec {
  silhouette: Silhouette;
  face: Face;
  shoulders: Shoulders;
  lower: Lower;
  head: Headgear;
  eyes: EyeStyle;
  aura: Aura;
  item: HeldItem;
  /** Basiskleur, accentkleur, gloedkleur. */
  colors: [string, string, string];
}

export interface KeySpirit {
  id: string;
  key: Key;
  name: Record<Lang, string>;
  epithet: Record<Lang, string>;
  spec: SpiritSpec;
}

function k(tonic: string, mode: Mode): Key {
  return { tonic, mode };
}

export const KEY_SPIRITS: KeySpirit[] = [
  {
    id: "C-major",
    key: k("C", "major"),
    name: { nl: "Sproet", en: "Pip" },
    epithet: { nl: "de onschuldige", en: "the innocent" },
    spec: {
      silhouette: "sprite", face: "round", shoulders: "none", lower: "float",
      head: "leaf", eyes: "wide", aura: "sparkle", item: "flower",
      colors: ["#cfe0a8", "#8fae5f", "#f6f2d6"],
    },
  },
  {
    id: "C-minor",
    key: k("C", "minor"),
    name: { nl: "Snik", en: "Pine" },
    epithet: { nl: "de liefdesklacht", en: "the lovelorn" },
    spec: {
      silhouette: "sage", face: "long", shoulders: "cloak", lower: "robe",
      head: "hood", eyes: "sleepy", aura: "rain", item: "lantern",
      colors: ["#9aa3bd", "#5b6383", "#d8c8e4"],
    },
  },
  {
    id: "Db-major",
    key: k("Db", "major"),
    name: { nl: "Loeris", en: "Wink" },
    epithet: { nl: "de scheve", en: "the sidelong" },
    spec: {
      silhouette: "wisp", face: "wide", shoulders: "ruff", lower: "tail",
      head: "tophat", eyes: "sharp", aura: "rings", item: "none",
      colors: ["#c9a9cf", "#7d5f8f", "#f2dcb8"],
    },
  },
  {
    id: "C#-minor",
    key: k("C#", "minor"),
    name: { nl: "Boetje", en: "Penn" },
    epithet: { nl: "de biechteling", en: "the confessor" },
    spec: {
      silhouette: "sage", face: "long", shoulders: "none", lower: "robe",
      head: "veil", eyes: "closed", aura: "glow", item: "book",
      colors: ["#8e93b0", "#464a66", "#cbd3e8"],
    },
  },
  {
    id: "D-major",
    key: k("D", "major"),
    name: { nl: "Hoera", en: "Huzzah" },
    epithet: { nl: "de zegevierende", en: "the victorious" },
    spec: {
      silhouette: "knight", face: "wide", shoulders: "pauldrons", lower: "legs",
      head: "crown", eyes: "sharp", aura: "sparkle", item: "sword",
      colors: ["#e8c86a", "#b98a2e", "#fff2c8"],
    },
  },
  {
    id: "D-minor",
    key: k("D", "minor"),
    name: { nl: "Peinsje", en: "Mull" },
    epithet: { nl: "de zwaarmoedige", en: "the melancholy" },
    spec: {
      silhouette: "tower", face: "round", shoulders: "cloak", lower: "robe",
      head: "hood", eyes: "sleepy", aura: "rain", item: "none",
      colors: ["#8fa2a8", "#4f6268", "#c9dde2"],
    },
  },
  {
    id: "Eb-major",
    key: k("Eb", "major"),
    name: { nl: "Trouwke", en: "Vow" },
    epithet: { nl: "de trouwe", en: "the devoted" },
    spec: {
      silhouette: "sage", face: "round", shoulders: "wings", lower: "robe",
      head: "halo", eyes: "calm", aura: "glow", item: "staff",
      colors: ["#e6cba6", "#b3865c", "#ffeccd"],
    },
  },
  {
    id: "Eb-minor",
    key: k("Eb", "minor"),
    name: { nl: "Grauw", en: "Grim" },
    epithet: { nl: "de spookachtige", en: "the ghostly" },
    spec: {
      silhouette: "wisp", face: "long", shoulders: "none", lower: "tail",
      head: "mask", eyes: "wide", aura: "smoke", item: "none",
      colors: ["#6e6a80", "#2f2c3d", "#a99fc4"],
    },
  },
  {
    id: "E-major",
    key: k("E", "major"),
    name: { nl: "Joechei", en: "Whoop" },
    epithet: { nl: "de uitgelaten", en: "the exuberant" },
    spec: {
      silhouette: "beast", face: "wide", shoulders: "none", lower: "legs",
      head: "flame", eyes: "wide", aura: "embers", item: "none",
      colors: ["#f2b45c", "#d07a2a", "#ffe6b0"],
    },
  },
  {
    id: "E-minor",
    key: k("E", "minor"),
    name: { nl: "Suisje", en: "Hush" },
    epithet: { nl: "de hoopvolle", en: "the hopeful" },
    spec: {
      silhouette: "sprite", face: "long", shoulders: "wings", lower: "float",
      head: "none", eyes: "calm", aura: "petals", item: "kite",
      colors: ["#a7bfa5", "#5f7d63", "#dcebd6"],
    },
  },
  {
    id: "F-major",
    key: k("F", "major"),
    name: { nl: "Sloom", en: "Amble" },
    epithet: { nl: "de inschikkelijke", en: "the obliging" },
    spec: {
      silhouette: "sprite", face: "wide", shoulders: "ruff", lower: "legs",
      head: "straw", eyes: "closed", aura: "none", item: "book",
      colors: ["#d8dcb4", "#8a9663", "#f5f4dc"],
    },
  },
  {
    id: "F-minor",
    key: k("F", "minor"),
    name: { nl: "Treur", en: "Knell" },
    epithet: { nl: "de bedroefde", en: "the grieving" },
    spec: {
      silhouette: "tower", face: "long", shoulders: "cloak", lower: "robe",
      head: "veil", eyes: "closed", aura: "rain", item: "chain",
      colors: ["#7b7784", "#3b3844", "#b0aabb"],
    },
  },
  {
    id: "F#-major",
    key: k("F#", "major"),
    name: { nl: "Doorzet", en: "Vault" },
    epithet: { nl: "de doorbijter", en: "the persistent" },
    spec: {
      silhouette: "knight", face: "long", shoulders: "pauldrons", lower: "legs",
      head: "crest", eyes: "sharp", aura: "glow", item: "sword",
      colors: ["#9fc6d8", "#3f7796", "#e2f2fb"],
    },
  },
  {
    id: "F#-minor",
    key: k("F#", "minor"),
    name: { nl: "Knaag", en: "Gnash" },
    epithet: { nl: "de knagende", en: "the gnawing" },
    spec: {
      silhouette: "beast", face: "beak", shoulders: "none", lower: "legs",
      head: "antlers", eyes: "sharp", aura: "smoke", item: "none",
      colors: ["#7f8ba0", "#394859", "#b6c3d8"],
    },
  },
  {
    id: "G-major",
    key: k("G", "major"),
    name: { nl: "Klaver", en: "Clover" },
    epithet: { nl: "de landelijke", en: "the rustic" },
    spec: {
      silhouette: "beast", face: "round", shoulders: "ruff", lower: "legs",
      head: "straw", eyes: "calm", aura: "petals", item: "bell",
      colors: ["#c7d47e", "#8a9c3a", "#f2f6cf"],
    },
  },
  {
    id: "G-minor",
    key: k("G", "minor"),
    name: { nl: "Mopper", en: "Grouse" },
    epithet: { nl: "de ontevredene", en: "the discontent" },
    spec: {
      silhouette: "knight", face: "wide", shoulders: "pauldrons", lower: "legs",
      head: "horns", eyes: "sharp", aura: "smoke", item: "chain",
      colors: ["#a2907a", "#5c5245", "#d6c8ad"],
    },
  },
  {
    id: "Ab-major",
    key: k("Ab", "major"),
    name: { nl: "Eeuw", en: "Aeon" },
    epithet: { nl: "de tijdloze", en: "the timeless" },
    spec: {
      silhouette: "tower", face: "long", shoulders: "wings", lower: "robe",
      head: "halo", eyes: "closed", aura: "glow", item: "staff",
      colors: ["#b9b1c9", "#6a6183", "#e6e0f2"],
    },
  },
  {
    id: "Ab-minor",
    key: k("Ab", "minor"),
    name: { nl: "Benard", en: "Wheeze" },
    epithet: { nl: "de benauwde", en: "the stifled" },
    spec: {
      silhouette: "sage", face: "wide", shoulders: "cloak", lower: "robe",
      head: "mask", eyes: "closed", aura: "smoke", item: "chain",
      colors: ["#75707f", "#37333f", "#a49cb2"],
    },
  },
  {
    id: "A-major",
    key: k("A", "major"),
    name: { nl: "Blos", en: "Blush" },
    epithet: { nl: "de verliefde", en: "the smitten" },
    spec: {
      silhouette: "sprite", face: "round", shoulders: "wings", lower: "float",
      head: "crest", eyes: "wide", aura: "petals", item: "bell",
      colors: ["#f0c0c4", "#c9737e", "#ffe4e6"],
    },
  },
  {
    id: "A-minor",
    key: k("A", "minor"),
    name: { nl: "Wieg", en: "Lull" },
    epithet: { nl: "de zachtmoedige", en: "the gentle" },
    spec: {
      silhouette: "sage", face: "round", shoulders: "ruff", lower: "robe",
      head: "hood", eyes: "calm", aura: "glow", item: "flower",
      colors: ["#c3b7cf", "#7b6c92", "#eee6f5"],
    },
  },
  {
    id: "Bb-major",
    key: k("Bb", "major"),
    name: { nl: "Vergezicht", en: "Yonder" },
    epithet: { nl: "de hoopvolle", en: "the aspiring" },
    spec: {
      silhouette: "sprite", face: "long", shoulders: "wings", lower: "float",
      head: "none", eyes: "calm", aura: "sparkle", item: "kite",
      colors: ["#bcd6e0", "#5f8b9c", "#e9f6fa"],
    },
  },
  {
    id: "Bb-minor",
    key: k("Bb", "minor"),
    name: { nl: "Spot", en: "Jeer" },
    epithet: { nl: "de spottende", en: "the mocking" },
    spec: {
      silhouette: "wisp", face: "wide", shoulders: "ruff", lower: "tail",
      head: "tophat", eyes: "sharp", aura: "smoke", item: "hourglass",
      colors: ["#5f6478", "#292d3c", "#9aa1bb"],
    },
  },
  {
    id: "B-major",
    key: k("B", "major"),
    name: { nl: "Raas", en: "Rage" },
    epithet: { nl: "de felle", en: "the fierce" },
    spec: {
      silhouette: "knight", face: "beak", shoulders: "pauldrons", lower: "legs",
      head: "crest", eyes: "sharp", aura: "embers", item: "sword",
      colors: ["#d97a5f", "#9c3d2c", "#ffd0b8"],
    },
  },
  {
    id: "B-minor",
    key: k("B", "minor"),
    name: { nl: "Gedwee", en: "Bide" },
    epithet: { nl: "de berustende", en: "the resigned" },
    spec: {
      silhouette: "tower", face: "long", shoulders: "none", lower: "robe",
      head: "none", eyes: "closed", aura: "rings", item: "hourglass",
      colors: ["#93a4ae", "#4d6069", "#d3e2e8"],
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
