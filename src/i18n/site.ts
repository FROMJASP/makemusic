// Teksten van de landingspagina.

import type { Lang } from "./dict";

const nl = {
  navFeatures: "Wat het doet",
  navDownload: "Download",
  openApp: "Open in je browser",
  kicker: "Gitaar · zang · je eigen liedjes",
  title: "Leer muziek door het te maken.",
  lead:
    "Haal de liedjes die je mooi vindt uit elkaar, schrijf je eigen en neem ze op. Een studio, een notatieprogramma en een geduldige leraar in één, ook als je nog nooit van een toonsoort hebt gehoord.",
  downloadFor: (os: string) => `Download voor ${os}`,
  downloadAll: "Download",
  tryBrowser: "Probeer het in je browser",
  free: "Gratis · Windows, Mac en Linux",

  heroCaption: "C majeur op de hoge snaren: grondtoon, terts en kwint, in drie liggingen.",
  heroProgression: "Een van de meest gespeelde rijtjes in de popmuziek",

  statusWorks: "Werkt al",
  statusDesktop: "In de desktop-app",
  statusSoon: "Binnenkort",

  journeyTitle: "Van liedje naar begrip",
  journeyIntro: "Je leert niet uit een boek maar aan een liedje dat je zelf kiest. De app wijst de weg; jouw oren doen het werk.",
  journey: [
    { t: "Kies een liedje", d: "Uit je Spotify of gewoon op titel. Het stuk dat je wilt snappen speelt in een lus." },
    { t: "Vind de grondtoon", d: "Een bromtoon eronder; schuif tot het rust geeft. Dat is je toonsoort, en nu weet je waarom." },
    { t: "Hoor de akkoorden", d: "Zeven akkoorden passen in die toonsoort. Speel ze mee en hoor welke klopt." },
    { t: "Speel en neem op", d: "Met de juiste greep op de hals, de tekst erbij, en zoveel sporen als je wilt." },
  ],

  featuresTitle: "Wat er in zit",
  features: [
    {
      t: "Een echte studio",
      d: "Opnemen met een metronoom die tempo- en maatsoortwisselingen volgt, meerdere sporen, per maat je beste poging kiezen. De desktop-app praat rechtstreeks met je geluidskaart, zodat je jezelf zonder hoorbare vertraging hoort.",
      s: "desktop",
    },
    {
      t: "Stemmen in elke stemming",
      d: "Gitaar, bas en ukelele. Standaard, drop D, DADGAD, open G en meer. Met de microfoon, of op het gehoor met een toon die je zelf kunt laten klinken.",
      s: "works",
    },
    {
      t: "Drieklanken op de hals",
      d: "Zie waar elk akkoord ligt, in elke omkering en op elke snarenset, en test jezelf tot je ze blind vindt.",
      s: "works",
    },
    {
      t: "Toonsoorten met een gezicht",
      d: "Vierentwintig toonsoorten, elk met een eigen karakter, hun akkoorden, voortekens en de vijf CAGED-posities.",
      s: "works",
    },
    {
      t: "Noten en tab",
      d: "Partituur en tabulatuur naast je opname, gelijk lopend. Guitar Pro- en MusicXML-bestanden openen en bewaren.",
      s: "soon",
    },
    {
      t: "Samen uitvogelen",
      d: "Zie of iemand een liedje al heeft uitgezocht en hoeveel mensen het bevestigden. Of doe het eerst zelf en vergelijk daarna.",
      s: "soon",
    },
  ] as { t: string; d: string; s: "works" | "desktop" | "soon" }[],

  truthTitle: "Wat we zeggen, klopt",
  truthBody:
    "Een verkeerde noot in een lesboek is niet lelijk maar fout: wie hem naspeelt hoort iets anders dan er staat. Daarom wordt alles wat makemusic over muziek zegt nagerekend tegen een met de hand geschreven waarheid. Elke toonsoort met zijn spelling, elke greep, elke drieklank op de hele hals, en of de toon die je hoort ook echt de toon is die er staat.",
  truthChecks: ["24 toonsoorten", "elke greep klinkt als zijn akkoord", "48 drieklanken op 4 snarensets", "tonen tot op een cent zuiver"],

  downloadTitle: "Download makemusic",
  downloadIntro: "De desktop-app heeft alles van de browserversie, plus opnemen met je geluidskaart zonder hoorbare vertraging.",
  downloadSoon: "De eerste versie staat er bijna. Kom snel terug, of probeer het intussen in je browser.",
  notYet: "Nog niet beschikbaar",
  version: (v: string, pre: boolean) => `Versie ${v}${pre ? " (proefversie)" : ""}`,
  windows: "Windows",
  windowsReq: "Windows 10 of nieuwer",
  mac: "Mac",
  macArm: "Mac met Apple-chip",
  macArmReq: "M1 of nieuwer, macOS 11 of nieuwer",
  macIntel: "Mac met Intel",
  macIntelReq: "macOS 10.15 of nieuwer",
  macWhich: "Welke heb ik? Appelmenu > Over deze Mac: staat er Chip, dan Apple; staat er Processor, dan Intel.",
  linux: "Linux",
  linuxReq: "Ubuntu 22.04, Debian 12 of vergelijkbaar",
  appImage: "AppImage (werkt overal)",
  deb: ".deb (Ubuntu, Debian)",
  rpm: ".rpm (Fedora)",
  unsignedTitle: "Eerste keer openen",
  unsignedBody:
    "De app is nog niet ondertekend, dus je systeem waarschuwt. Op Windows: Meer informatie, dan Toch uitvoeren. Op de Mac: rechtsklik op de app, Open, en nog een keer Open.",
  footer: "Gemaakt door IAM Studios",
  source: "Broncode (AGPLv3)",
  lyricsCredit: "Songteksten via",
};

export type SiteDict = typeof nl;

const en: SiteDict = {
  navFeatures: "What it does",
  navDownload: "Download",
  openApp: "Open in your browser",
  kicker: "Guitar · vocals · your own songs",
  title: "Learn music by making it.",
  lead:
    "Take apart the songs you love, write your own and record them. A studio, a notation program and a patient teacher in one, even if you have never heard of a key.",
  downloadFor: (os: string) => `Download for ${os}`,
  downloadAll: "Download",
  tryBrowser: "Try it in your browser",
  free: "Free · Windows, Mac and Linux",

  heroCaption: "C major on the high strings: root, third and fifth, in three positions.",
  heroProgression: "One of the most played progressions in pop music",

  statusWorks: "Works today",
  statusDesktop: "In the desktop app",
  statusSoon: "Coming soon",

  journeyTitle: "From song to understanding",
  journeyIntro: "You don't learn from a book but from a song you pick yourself. The app shows the way; your ears do the work.",
  journey: [
    { t: "Pick a song", d: "From your Spotify or simply by title. The part you want to understand plays in a loop." },
    { t: "Find the home note", d: "A drone underneath; slide until it feels at rest. That is your key, and now you know why." },
    { t: "Hear the chords", d: "Seven chords fit that key. Play them along and hear which one is right." },
    { t: "Play and record", d: "With the right shape on the neck, the lyrics alongside, and as many tracks as you like." },
  ],

  featuresTitle: "What's inside",
  features: [
    {
      t: "A real studio",
      d: "Record to a metronome that follows tempo and time-signature changes, multiple tracks, and pick your best take per bar. The desktop app talks straight to your audio interface, so you hear yourself without audible delay.",
      s: "desktop",
    },
    {
      t: "Tune to any tuning",
      d: "Guitar, bass and ukulele. Standard, drop D, DADGAD, open G and more. With the microphone, or by ear with a tone you can play yourself.",
      s: "works",
    },
    {
      t: "Triads on the neck",
      d: "See where every chord sits, in every inversion and on every string set, and test yourself until you find them blind.",
      s: "works",
    },
    {
      t: "Keys with a face",
      d: "Twenty-four keys, each with its own character, their chords, key signatures and the five CAGED positions.",
      s: "works",
    },
    {
      t: "Notation and tab",
      d: "Score and tablature next to your recording, in sync. Open and save Guitar Pro and MusicXML files.",
      s: "soon",
    },
    {
      t: "Figure it out together",
      d: "See whether someone already worked out a song and how many people confirmed it. Or do it yourself first and compare afterwards.",
      s: "soon",
    },
  ],

  truthTitle: "What we say is right",
  truthBody:
    "A wrong note in a lesson isn't ugly but wrong: whoever plays it hears something other than what's written. That's why everything makemusic says about music is checked against a hand-written truth. Every key with its spelling, every chord shape, every triad across the neck, and whether the pitch you hear is really the pitch on the page.",
  truthChecks: ["24 keys", "every shape sounds like its chord", "48 triads on 4 string sets", "pitches true to a cent"],

  downloadTitle: "Download makemusic",
  downloadIntro: "The desktop app has everything from the browser version, plus recording through your audio interface without audible delay.",
  downloadSoon: "The first version is almost here. Check back soon, or try it in your browser meanwhile.",
  notYet: "Not available yet",
  version: (v: string, pre: boolean) => `Version ${v}${pre ? " (preview)" : ""}`,
  windows: "Windows",
  windowsReq: "Windows 10 or newer",
  mac: "Mac",
  macArm: "Mac with Apple chip",
  macArmReq: "M1 or newer, macOS 11 or newer",
  macIntel: "Mac with Intel",
  macIntelReq: "macOS 10.15 or newer",
  macWhich: "Which one do I have? Apple menu > About This Mac: if it says Chip, Apple; if it says Processor, Intel.",
  linux: "Linux",
  linuxReq: "Ubuntu 22.04, Debian 12 or similar",
  appImage: "AppImage (runs anywhere)",
  deb: ".deb (Ubuntu, Debian)",
  rpm: ".rpm (Fedora)",
  unsignedTitle: "Opening it the first time",
  unsignedBody:
    "The app isn't signed yet, so your system will warn you. On Windows: More info, then Run anyway. On a Mac: right-click the app, Open, and Open once more.",
  footer: "Made by IAM Studios",
  source: "Source code (AGPLv3)",
  lyricsCredit: "Lyrics via",
};

export const SITE: Record<Lang, SiteDict> = { nl, en };
