// Teksten van de landingspagina.

import type { Lang } from "./dict";

const nl = {
  navFeatures: "Wat het doet",
  navDownload: "Download",
  openApp: "Open de studio",
  kicker: "Opnemen · bewerken · mixen · gratis",
  title: "Een complete DAW. Gratis.",
  lead:
    "Neem op, knip, comp, programmeer drums, mix met effecten en exporteer, met de indeling die je kent van Pro Tools. Met een eigen geluidsmotor voor Windows, Mac en Linux.",
  downloadFor: (os: string) => `Download voor ${os}`,
  downloadAll: "Download",
  tryBrowser: "Open in je browser",
  free: "Gratis en open source · Windows, Mac en Linux",


  statusWorks: "Werkt al",
  statusDesktop: "In de desktop-app",
  statusSoon: "Binnenkort",

  journeyTitle: "Van idee tot mix",
  journeyIntro: "Alles wat je nodig hebt om een nummer af te maken, in één venster.",
  journey: [
    { t: "Schrijf", d: "Akkoorden, tempo, toonsoort en delen. Een drumpatroon eronder en je hebt een basis." },
    { t: "Neem op", d: "Meerdere sporen tegelijk vanaf je geluidskaart, in een lus met een take per ronde." },
    { t: "Bewerk", d: "Knippen, fades, crossfades, per maat je beste take kiezen, volume per region." },
    { t: "Mix en exporteer", d: "Faders, pan, EQ, compressor, reverb en delay, en een WAV of losse stems eruit." },
  ],

  featuresTitle: "Wat er in zit",
  features: [
    {
      t: "Edit- en Mix-venster",
      d: "Sporen, regions met fades en crossfades, takes en comping, een mixer met inserts. Wisselen met één toets, zoals in Pro Tools.",
      s: "works",
    },
    {
      t: "Opnemen",
      d: "Vanaf elke geluidskaart, mono of stereo, met gemeten vertraging die automatisch wordt rechtgezet, en loop-opnemen met een take per ronde.",
      s: "works",
    },
    {
      t: "Drumsequencer",
      d: "Een stappenraster zoals de channel rack van FL Studio, met eigen klanken, swing, velocity en grooves om mee te beginnen.",
      s: "works",
    },
    {
      t: "Effecten",
      d: "EQ, compressor, reverb, delay en limiter op elk spoor en op de master. Wat je hoort is wat je exporteert.",
      s: "works",
    },
    {
      t: "Exporteren",
      d: "Een mixdown in WAV, 16 of 24 bit, of alle sporen als losse stems in één zip.",
      s: "works",
    },
    {
      t: "Jouw sneltoetsen",
      d: "Sets per persoon, met templates van Pro Tools, Logic, Ableton, Cubase en REAPER. Klik op een knop en kies zijn toets.",
      s: "works",
    },
    {
      t: "Akkoorden en toonsoort",
      d: "Typ akkoorden in de tijdlijn, transponeer, en zie welke akkoorden bij je toonsoort horen. Handig, niet verplicht.",
      s: "works",
    },
    {
      t: "Lage vertraging",
      d: "De desktop-app praat rechtstreeks met je geluidskaart (ook ASIO), zodat je jezelf zonder hoorbare vertraging hoort.",
      s: "soon",
    },
    {
      t: "Piano roll en MIDI",
      d: "Instrumenten spelen en bewerken met een piano roll en je MIDI-keyboard.",
      s: "soon",
    },
  ] as { t: string; d: string; s: "works" | "desktop" | "soon" }[],

  truthTitle: "Gratis en van iedereen",
  truthBody:
    "OhMyDAW is open source onder de AGPL. Geen abonnement, geen advertenties. Je opnames blijven op je eigen computer; alleen je projectgegevens staan op de server. Wil je iets verbeteren of toevoegen? De code staat open en bijdragen zijn welkom.",
  truthChecks: ["geen abonnement", "open source (AGPL-3.0)", "opnames blijven bij jou", "Windows, Mac en Linux"],

  downloadTitle: "Download OhMyDAW",
  downloadIntro: "Dezelfde studio in een eigen venster, die zichzelf bijwerkt. Opnemen zonder hoorbare vertraging komt er binnenkort bij.",
  downloadSoon: "De eerste versie staat er bijna. Kom snel terug.",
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
    "De app is nog niet ondertekend, dus je systeem waarschuwt. Op Windows: Meer informatie, dan Toch uitvoeren. Op de Mac: zie de stappen hieronder.",
  macFixTitle: "Zegt je Mac \"OhMyDAW is damaged and can't be opened\"?",
  macFixWhy: "Er is niets mis met het bestand: macOS blokkeert gedownloade apps die Apple nog niet heeft gecontroleerd. Daar werken we aan.",
  macFixSteps: [
    "Sleep OhMyDAW uit het gedownloade bestand naar Apps en klik bij de waarschuwing op Annuleer.",
    "Open Terminal (Cmd+spatie, typ Terminal), plak dit commando en druk op Enter. Daarna opent OhMyDAW gewoon.",
  ],
  macFixCopy: "Kopieer",
  macFixCopied: "Gekopieerd",
  footer: "Gratis en open source",
  source: "Broncode (AGPLv3)",
  contribute: "Meebouwen",
  lyricsCredit: "Songteksten via",
};

export type SiteDict = typeof nl;

const en: SiteDict = {
  navFeatures: "What it does",
  navDownload: "Download",
  openApp: "Open the studio",
  kicker: "Record · edit · mix · free",
  title: "A complete DAW. Free.",
  lead:
    "Record, cut, comp, program drums, mix with effects and export, in the layout you know from Pro Tools. With its own audio engine for Windows, Mac and Linux.",
  downloadFor: (os: string) => `Download for ${os}`,
  downloadAll: "Download",
  tryBrowser: "Open in your browser",
  free: "Free and open source · Windows, Mac and Linux",


  statusWorks: "Works today",
  statusDesktop: "In the desktop app",
  statusSoon: "Coming soon",

  journeyTitle: "From idea to mix",
  journeyIntro: "Everything you need to finish a song, in one window.",
  journey: [
    { t: "Write", d: "Chords, tempo, key and sections. Put a drum pattern under it and you have a foundation." },
    { t: "Record", d: "Several tracks at once from your audio interface, in a loop with one take per pass." },
    { t: "Edit", d: "Cut, fades, crossfades, pick your best take per bar, volume per region." },
    { t: "Mix and export", d: "Faders, pan, EQ, compressor, reverb and delay, and out comes a WAV or separate stems." },
  ],

  featuresTitle: "What's inside",
  features: [
    {
      t: "Edit and Mix windows",
      d: "Tracks, regions with fades and crossfades, takes and comping, a mixer with inserts. Switch with one key, like in Pro Tools.",
      s: "works",
    },
    {
      t: "Recording",
      d: "From any audio interface, mono or stereo, with measured latency corrected automatically, and loop recording with one take per pass.",
      s: "works",
    },
    {
      t: "Drum sequencer",
      d: "A step grid like FL Studio's channel rack, with its own sounds, swing, velocity and grooves to start from.",
      s: "works",
    },
    {
      t: "Effects",
      d: "EQ, compressor, reverb, delay and limiter on every track and on the master. What you hear is what you export.",
      s: "works",
    },
    {
      t: "Export",
      d: "A mixdown as WAV, 16 or 24 bit, or every track as separate stems in one zip.",
      s: "works",
    },
    {
      t: "Your hotkeys",
      d: "Sets per person, with templates from Pro Tools, Logic, Ableton, Cubase and REAPER. Click a button and pick its key.",
      s: "works",
    },
    {
      t: "Chords and key",
      d: "Type chords into the timeline, transpose, and see which chords belong to your key. Handy, never in the way.",
      s: "works",
    },
    {
      t: "Low latency",
      d: "Its own audio engine talks straight to your audio interface: ASIO on Windows, Core Audio on Mac, ALSA and JACK on Linux, with the buffer size you choose.",
      s: "works",
    },
    {
      t: "Piano roll and MIDI",
      d: "Play and edit instruments with a piano roll and your MIDI keyboard.",
      s: "soon",
    },
  ],

  truthTitle: "Free, and everyone's",
  truthBody:
    "OhMyDAW is open source under the AGPL. No subscription, no ads. Your recordings stay on your own computer, and you don't need an account. Want to improve or add something? The code is open and contributions are welcome.",
  truthChecks: ["no subscription", "open source (AGPL-3.0)", "recordings stay with you", "Windows, Mac and Linux"],

  downloadTitle: "Download OhMyDAW",
  downloadIntro: "A native audio engine that talks straight to your interface, and it updates itself.",
  downloadSoon: "The first version is almost here. Check back soon.",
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
    "The app isn't signed yet, so your system will warn you. On Windows: More info, then Run anyway. On a Mac, see the steps below.",
  macFixTitle: "Mac says \"OhMyDAW is damaged and can't be opened\"?",
  macFixWhy: "Nothing is wrong with the file: macOS blocks downloaded apps that aren't notarized by Apple yet. We're working on that.",
  macFixSteps: [
    "Drag OhMyDAW from the downloaded file into Applications, and click Cancel on the warning.",
    "Open Terminal (Cmd+Space, type Terminal), paste this command and press Enter. After that OhMyDAW opens normally.",
  ],
  macFixCopy: "Copy",
  macFixCopied: "Copied",
  footer: "Free and open source",
  source: "Source code (AGPLv3)",
  contribute: "Contribute",
  lyricsCredit: "Lyrics via",
};

export const SITE: Record<Lang, SiteDict> = { nl, en };
