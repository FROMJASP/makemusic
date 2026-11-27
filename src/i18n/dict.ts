export type Lang = "nl" | "en";

export const LANGS: { code: Lang; label: string }[] = [
  { code: "nl", label: "Nederlands" },
  { code: "en", label: "English" },
];

export interface Dict {
  tabQuests: string;
  tabKeys: string;
  tabPieces: string;
  tabSettings: string;
  brand: string;

  questsTitle: string;
  keysTitle: string;
  keysIntro: string;
  statLight: string;
  statTension: string;
  statWarmth: string;
  statWeight: string;
  cosmetics: string;
  locked: string;
  cosmeticsHint: string;
  chordsInKey: string;
  signatureLabel: string;
  sharpsWord: string;
  flatsWord: string;
  noneWord: string;
  relativeLabel: string;
  relativeWhat: string;
  relativeWhy: string;
  parallelWhat: string;
  parallelWhy: string;
  sameNotes: string;
  changedNotes: (list: string) => string;
  sharedChords: (list: string) => string;
  parallelLabel: string;
  openChordsLabel: string;
  openChordsOf: (n: number) => string;
  onGuitarLabel: string;
  guitarEasy: string;
  guitarMedium: string;
  guitarHard: string;
  capoLabel: string;
  capoTip: (fret: number, key: string) => string;
  slotHat: string;
  slotEyewear: string;
  slotItem: string;
  dragToTurn: string;
  scrollToZoom: string;
  viewSpirit: string;
  viewNeck: string;
  viewPov: string;
  povHint: string;
  fretboard: string;
  wholeKey: string;
  cagedHint: string;
  shapeWord: string;
  allShapes: string;
  pentatonic: string;
  wholeScale: string;
  pentaHint: string;
  bothLabel: string;
  rootNote: string;
  degreeLabel: string;
  noteLabel: string;
  showAs: string;
  questsWith: (name: string) => string;
  chooseCompanion: string;
  chooseCompanionHint: string;
  chooseSecond: string;
  chooseSecondHint: string;
  companion: string;
  change: string;
  withCompanion: (a: string) => string;
  andThen: (b: string) => string;
  yourCompanion: string;
  pickAnother: string;
  inThisChord: string;
  pieces: (n: number) => string;
  questsIntro: string;
  back: string;

  why: string;
  remember: string;
  asked: string;
  theQuest: string;
  reference: string;
  workArea: string;
  earlier: string;
  shapes: string;
  moreOnKey: (key: string) => string;

  supply: (key: string) => string;
  dragHint: string;
  pickChord: string;
  clearBar: string;
  untitled: string;
  writtenIn: string;
  verse: string;
  chorus: string;
  newPart: string;
  addBars: string;
  removePart: string;
  ownKey: string;
  partInKey: string;
  addPart: string;
  lyrics: string;
  lyricsHint: string;
  play: string;
  record: string;
  recording: string;
  input: string;
  audioSettings: string;
  audioHint: string;
  inputChannel: string;
  channelN: (n: number) => string;
  output: string;
  systemDefault: string;
  testLevel: string;
  goToSettings: string;
  monoNote: string;
  connect: string;
  disconnect: string;
  levelLabel: string;
  takesLabel: string;
  noTakes: string;
  takeName: (n: number) => string;
  deleteTake: string;
  playTake: string;
  nudgeEarlier: string;
  nudgeLater: string;
  nudgeHint: string;
  takeElsewhere: string;
  takeElsewhereHint: string;
  latencyTitle: string;
  latencyHint: string;
  latencyMeasure: string;
  latencyBusy: string;
  latencyMeasured: (ms: number) => string;
  latencyGuessed: string;
  latencyByHand: string;
  latencyForget: string;
  latencyFailed: string;
  localAudio: string;
  localAudioHint: string;
  localAudioUsed: (mb: string) => string;
  clearLocalAudio: string;
  loop: string;
  positionLabel: string;
  partsTrack: string;
  armTrack: string;
  disarmTrack: string;
  removeTrack: string;
  addTrack: string;
  trackN: (n: number) => string;
  monitor: string;
  monitorHint: string;
  delayLabel: (ms: number) => string;
  delayHint: string;
  inputShort: string;
  inputPickHint: string;
  channelPair: (a: number, b: number) => string;
  gain: string;
  gainHint: string;
  mono: string;
  stereo: string;
  stereoHint: string;
  chordsTrack: string;
  audioTrack: string;
  rulerHint: string;
  lyricsOf: (name: string) => string;
  countingIn: string;
  recordHint: string;
  noInput: string;
  inputOpenLabel: (n: number) => string;
  inputClosed: string;
  outputLabel: string;
  outputGone: string;
  useSystemOutput: string;
  loopOff: string;
  loopWhole: string;
  loopBars: (a: number, b: number) => string;
  loopThisPart: string;
  loopFromHere: string;
  loopToHere: string;
  loopHint: string;
  chordsAlong: string;
  lapCount: (n: number) => string;
  takeLapName: (n: number, lap: number) => string;
  takeBars: (a: number, b: number) => string;
  compTitle: string;
  compHint: string;
  compNoTakes: string;
  compPlay: string;
  compStop: string;
  compClear: string;
  compAll: string;
  compEmpty: string;
  barNumber: (n: number) => string;
  micDenied: string;
  stop: string;
  tempo: string;
  metronome: string;
  countIn: string;
  countInHint: string;
  playPart: string;
  newSheet: string;
  discard: string;
  saved: string;
  saving: string;
  nothingYet: string;
  secondVoice: string;
  remove: string;
  dragToReorder: string;
  removeBar: string;
  triadsOnStrings: (set: string) => string;
  fullShapes: string;
  shapeNames: Record<string, string>;
  notPlayable: string;
  partialShape: string;
  voices: (n: number) => string;

  roleRest: string;
  roleMoving: string;
  roleTension: string;
  roleHint: string;

  rootPosition: string;
  firstInversion: string;
  secondInversion: string;

  major: string;
  minor: string;

  piecesTitle: string;
  piecesEmpty: string;
  loosePiece: string;

  settingsTitle: string;
  language: string;
  languageHint: string;

  cKey: (key: string) => string;
  cMode: (mode: string) => string;

  // Constraint-teksten
  cIn: (key: string) => string;
  cInDetail: (key: string) => string;
  cContains: (parts: string) => string;
  cContainsDetail: (missing: string) => string;
  cMinBars: (n: number) => string;
  cMinBarsDetail: (a: number, b: number) => string;
  cDegrees: (list: string) => string;
  cDegreesDetail: (missing: string) => string;
  cProgression: (seq: string) => string;
  cProgressionDetail: string;
  cEndsOn: (where: string, numeral: string) => string;
  cEndsOnDetail: (numeral: string) => string;
  cEndsOnEmpty: string;
  cLastSection: string;
  cDiatonic: string;
  cDiatonicDetail: (stray: string) => string;
  cTriadLine: (n: number) => string;
  cTriadLineDetail: (a: number, b: number) => string;
  cInversions: (n: number) => string;
  cInversionsDetail: (n: number) => string;
  cStringSets: (n: number) => string;
  cStringSetsDetail: (n: number) => string;
  cModulation: (key: string) => string;
  cModulationDetail: string;
}

const nl: Dict = {
  tabQuests: "Quests",
  tabKeys: "Toonsoorten",
  tabPieces: "Mijn stukken",
  tabSettings: "Instellingen",
  brand: "gitaar",

  questsTitle: "Quests",
  keysTitle: "Toonsoorten",
  keysIntro:
    "Elke toonsoort heeft een eigen karakter. Deze beschrijvingen komen uit de klassieke lijst van Schubart uit 1806, die musici nog altijd gebruiken.",
  statLight: "Licht",
  statTension: "Spanning",
  statWarmth: "Warmte",
  statWeight: "Gewicht",
  cosmetics: "Uitrusting",
  locked: "op slot",
  cosmeticsHint: "Rond quests af om hoeden, brillen en voorwerpen vrij te spelen.",
  chordsInKey: "Akkoorden",
  signatureLabel: "Voortekens",
  sharpsWord: "kruisen",
  flatsWord: "mollen",
  noneWord: "geen",
  relativeLabel: "Parallel",
  relativeWhat: "Dezelfde zeven noten, ander zwaartepunt.",
  relativeWhy:
    "Je speelt exact dezelfde akkoorden, maar je laat een ander akkoord het thuisgevoel geven. Daarom klinkt het somberder zonder dat je iets nieuws hoeft te leren. De snelste manier om een stuk van kleur te laten veranderen.",
  parallelWhat: "Zelfde grondtoon, andere modus.",
  parallelWhy:
    "Het thuisakkoord blijft op dezelfde plek staan, maar een paar noten schuiven een halve toon. Daardoor klinkt het echt anders terwijl je greep nauwelijks verandert. Veel nummers wisselen hiertussen binnen één couplet.",
  sameNotes: "Alle zeven noten zijn hetzelfde",
  changedNotes: (list) => `Verandert: ${list}`,
  sharedChords: (list) => `Gedeelde akkoorden: ${list}`,
  parallelLabel: "Gelijknamig",
  openChordsLabel: "Open akkoorden",
  openChordsOf: (n) => `${n} van de 7`,
  onGuitarLabel: "Op gitaar",
  guitarEasy: "ligt makkelijk, veel open snaren",
  guitarMedium: "gaat prima, een paar barrés",
  guitarHard: "vrijwel alles barré",
  capoLabel: "Capo",
  capoTip: (fret, key) => `capo ${fret}, speel in ${key}`,
  slotHat: "Hoofd",
  slotEyewear: "Bril",
  slotItem: "In de hand",
  dragToTurn: "sleep om te draaien",
  scrollToZoom: "scroll om in te zoomen",
  viewSpirit: "Figuur",
  viewNeck: "Hals",
  viewPov: "Vanaf je schoot",
  povHint:
    "Zoals je je eigen gitaar ziet als je naar beneden kijkt. Let op: de lage E ligt hier bovenaan, precies andersom dan in een akkoorddiagram. Daar gaat het bij de meesten mis.",
  fretboard: "Hals",
  wholeKey: "hele toonsoort",
  cagedHint:
    "CAGED: vijf vormen die elkaar op de hals opvolgen en elkaar overlappen. Elke band is een vorm; klik op een letter om alleen die positie te zien.",
  shapeWord: "vorm",
  allShapes: "alle vormen",
  pentatonic: "pentatonisch",
  wholeScale: "hele toonladder",
  pentaHint:
    "Pentatonisch laat twee van de zeven noten weg: de vierde en de zevende. Die twee botsen het snelst met de akkoorden, dus wat overblijft klinkt bijna altijd goed. Daarom staan er in de meeste CAGED-diagrammen maar vijf noten per octaaf.",
  bothLabel: "noot + trap",
  rootNote: "grondtoon",
  degreeLabel: "trap",
  noteLabel: "noot",
  showAs: "toon",
  questsWith: (name) => `Quests met ${name}`,
  chooseCompanion: "Kies je metgezel",
  chooseCompanionHint: "In welke toonsoort ga je deze quest doen? Het karakter dat je kiest hoort bij die toonsoort.",
  chooseSecond: "En naar wie ga je toe?",
  chooseSecondHint: "Deze quest gaat van de ene toonsoort naar de andere. Kies de tweede.",
  companion: "Metgezel",
  change: "wissel",
  withCompanion: (a) => `met ${a}`,
  andThen: (b) => `naar ${b}`,
  yourCompanion: "Jouw metgezel",
  pickAnother: "kies een ander karakter",
  inThisChord: "in dit akkoord",
  pieces: (n) => `${n} ${n === 1 ? "stuk" : "stukken"}`,
  questsIntro:
    "Elke quest geeft je een paar beperkingen en verder niets. Schrijf er zoveel stukken onder als je wil, niemand kijkt ze na.",
  back: "quests",

  why: "Waarom",
  remember: "Onthoud dit",
  asked: "Gevraagd",
  theQuest: "De opdracht",
  reference: "Naslag",
  workArea: "Je stuk",
  earlier: "Eerder geschreven",
  shapes: "Grepen",
  moreOnKey: (key) => `Meer over ${key}`,

  supply: (key) => `Voorraad in ${key}`,
  dragHint: "sleep een kaartje in een maat, of klik een maat aan",
  pickChord: "Kies een akkoord",
  clearBar: "leeg",
  untitled: "Naamloos",
  writtenIn: "geschreven in",
  verse: "Couplet",
  chorus: "Refrein",
  newPart: "Nieuw deel",
  addBars: "vier maten erbij",
  removePart: "deel weg",
  ownKey: "eigen toonsoort",
  partInKey: "dit deel in",
  addPart: "nog een deel",
  lyrics: "Tekst",
  lyricsHint: "Schrijf hier je regels. Eén regel per maat leest het prettigst.",
  play: "Afspelen",
  record: "Opnemen",
  recording: "Bezig met opnemen",
  input: "Ingang",
  audioSettings: "Geluid",
  audioHint:
    "Kies je geluidskaart en het kanaal waarop je speelt. Veel interfaces hebben meerdere ingangen; zonder keuze neem je altijd de eerste op.",
  inputChannel: "Kanaal",
  channelN: (n) => `Kanaal ${n}`,
  output: "Uitgang",
  systemDefault: "Systeemstandaard",
  testLevel: "Verbind en speel om het niveau te zien.",
  goToSettings: "instellingen",
  monoNote: "Er wordt één kanaal opgenomen, in mono.",
  connect: "Verbinden",
  disconnect: "Loskoppelen",
  levelLabel: "Niveau",
  takesLabel: "Opnames",
  noTakes: "Nog geen opnames.",
  takeName: (n) => `Take ${n}`,
  deleteTake: "verwijder",
  playTake: "hoor deze opname",
  nudgeEarlier: "tien milliseconden eerder",
  nudgeLater: "tien milliseconden later",
  nudgeHint: "Hoeveel er van het begin af gaat om de vertraging van het opnemen recht te trekken.",
  takeElsewhere: "elders",
  takeElsewhereHint: "Deze opname is op een andere computer gemaakt en staat daar.",
  latencyTitle: "Vertraging meten",
  latencyHint: "Wat je speelt komt later binnen dan de klik waarop je speelt. Dat verschil wordt van je opnames af gehaald zodat ze op hun plek staan. Meten kan als je uitgang je ingang bereikt: met een kabeltje van uit naar in, of gewoon met je speakers aan en een microfoon open. Je hoort een paar korte tikken.",
  latencyMeasure: "Meet de vertraging",
  latencyBusy: "aan het meten…",
  latencyMeasured: (ms) => `${ms} ms gemeten`,
  latencyGuessed: "nog niet gemeten",
  latencyByHand: "of zelf:",
  latencyForget: "vergeet de meting",
  latencyFailed: "De tikken kwamen niet terug. Je uitgang bereikt je ingang niet, of het stond te zacht. Zet je speakers aan met de microfoon open, of leg een kabeltje van uit naar in. Anders kun je het getal met de hand invullen.",
  localAudio: "Opnames op deze computer",
  localAudioHint: "Je opnames blijven op de computer waarop je speelde. Alleen waar ze horen te liggen staat op de server, het geluid zelf niet. Op een andere computer zie je ze wel staan maar hoor je ze niet.",
  localAudioUsed: (mb) => `${mb} MB in gebruik`,
  clearLocalAudio: "alles wissen",
  loop: "Lus",
  positionLabel: "Maat",
  partsTrack: "Delen",
  armTrack: "Neem dit spoor mee",
  disarmTrack: "Sla dit spoor over",
  removeTrack: "spoor weg",
  addTrack: "spoor erbij",
  trackN: (n) => `Spoor ${n}`,
  monitor: "Meeluisteren",
  monitorHint: "Meeluisteren via je speakers gaat rondzingen. Doe dit met een koptelefoon op.",
  delayLabel: (ms) => `± ${ms} ms achter, en de ingang komt daar nog bij`,
  delayHint: "Meeluisteren via de browser loopt altijd achter. Heb je een geluidskaart met eigen meeluisteren, zet dat dan daar aan: die stuurt je gitaar rechtstreeks naar je koptelefoon, zonder omweg langs de computer.",
  inputShort: "In",
  inputPickHint: "Eén kanaal, of een paar als je in stereo wil opnemen.",
  channelPair: (a, b) => `Kanaal ${a}-${b}`,
  gain: "Gain",
  gainHint: "Hoeveel er bij moet. Dubbelklik zet hem terug op nul. Harder tilt de ruis mee omhoog.",
  mono: "1 kanaal",
  stereo: "2 kanalen",
  stereoHint: "Neem één kanaal op, of dit kanaal en de volgende samen.",
  chordsTrack: "Akkoorden",
  audioTrack: "Geluid",
  rulerHint: "Sleep over de maatnummers om een lus te maken.",
  lyricsOf: (name) => `Tekst bij ${name}`,
  countingIn: "aftellen",
  recordHint: "Opnemen. Staat er geen spoor scherp, dan wordt het eerste spoor gepakt.",
  noInput: "De ingang gaat niet open. Kijk bij Instellingen welke ingang er gekozen staat.",
  inputOpenLabel: (n) => (n === 1 ? "ingang open · 1 kanaal" : `ingang open · ${n} kanalen`),
  inputClosed: "ingang dicht",
  outputLabel: "Alles klinkt uit:",
  outputGone: "een uitgang die er niet meer is",
  useSystemOutput: "systeemstandaard",
  loopOff: "Lus uit",
  loopWhole: "hele stuk",
  loopBars: (a, b) => (a === b ? `maat ${a}` : `maat ${a}–${b}`),
  loopThisPart: "lus om dit deel",
  loopFromHere: "lus begint hier",
  loopToHere: "lus eindigt hier",
  loopHint: "In een lus krijgt elke ronde zijn eigen opname.",
  chordsAlong: "Akkoorden mee",
  lapCount: (n) => (n === 1 ? "1 ronde" : `${n} rondes`),
  takeLapName: (n, lap) => `Take ${n} · ronde ${lap}`,
  takeBars: (a, b) => (a === b ? `maat ${a}` : `maat ${a}–${b}`),
  compTitle: "Samenstellen",
  compHint: "Kies per maat welke opname je houdt. De rest blijft gewoon staan.",
  compNoTakes: "Neem eerst iets op, dan kun je hier kiezen.",
  compPlay: "Speel wat je koos",
  compStop: "Stoppen",
  compClear: "keuzes weg",
  compAll: "alles van deze",
  compEmpty: "Nog niets gekozen.",
  barNumber: (n) => `${n}`,
  micDenied: "Geen toegang tot de ingang. Sta het gebruik van de microfoon toe in je browser.",
  stop: "Stoppen",
  tempo: "Tempo",
  metronome: "Klik",
  countIn: "Aftellen",
  countInHint: "Vier tellen voordat het begint. Uit betekent: meteen los.",
  playPart: "speel dit deel",
  newSheet: "Nieuw blad",
  discard: "Weggooien",
  saved: "bewaard",
  saving: "bewaren…",
  nothingYet: "nog niets neergelegd",
  secondVoice: "tweede partij",
  remove: "weghalen",
  dragToReorder: "Verslepen om de volgorde te veranderen",
  removeBar: "Maat weghalen",
  triadsOnStrings: (set) => `Triads op snaren ${set}`,
  fullShapes: "Hele akkoord",
  shapeNames: { open: "open greep", eShape: "E-vorm barre", aShape: "A-vorm barre", dim: "verminderd", compact: "compacte greep" },
  notPlayable: "niet speelbaar",
  partialShape: "alleen de drieklank, niet het hele akkoord",
  voices: (n) => `${n} noten`,

  roleRest: "rust",
  roleMoving: "onderweg",
  roleTension: "spanning",
  roleHint:
    "Drie keer dezelfde drie noten, alleen in een andere volgorde. De onderste noot bepaalt hoe zwaar het akkoord staat.",

  rootPosition: "grondligging",
  firstInversion: "1e omkering",
  secondInversion: "2e omkering",

  major: "majeur",
  minor: "mineur",

  piecesTitle: "Mijn stukken",
  piecesEmpty: "Nog niets geschreven. Kies een quest en leg je eerste akkoord neer.",
  loosePiece: "losse schets",

  settingsTitle: "Instellingen",
  language: "Taal",
  languageHint: "Geldt voor de hele app, inclusief de teksten van de quests.",

  cKey: (key) => key,
  cMode: (mode) => mode,

  cIn: (key) => `Staat in ${key}`,
  cInDetail: (key) => `Je stuk staat nu in ${key}.`,
  cContains: (parts) => `Bevat ${parts}`,
  cContainsDetail: (missing) => `Nog leeg: ${missing}.`,
  cMinBars: (n) => `Minstens ${n} maten met akkoorden`,
  cMinBarsDetail: (a, b) => `${a} van ${b} ingevuld.`,
  cDegrees: (list) => `Gebruikt ${list}`,
  cDegreesDetail: (missing) => `Nog niet gebruikt: ${missing}.`,
  cProgression: (seq) => `Bevat ${seq} achter elkaar`,
  cProgressionDetail: "Deze volgorde staat er nog niet in.",
  cEndsOn: (where, numeral) => `${where} eindigt op ${numeral}`,
  cEndsOnDetail: (numeral) => `Eindigt nu op ${numeral}.`,
  cEndsOnEmpty: "Nog geen akkoorden.",
  cLastSection: "Laatste deel",
  cDiatonic: "Alleen akkoorden uit de toonsoort",
  cDiatonicDetail: (stray) => `Buiten de toonsoort: ${stray}.`,
  cTriadLine: (n) => `Tweede partij in triads over minstens ${n} maten`,
  cTriadLineDetail: (a, b) => `${a} van ${b} maten hebben een triad-greep.`,
  cInversions: (n) => `Minstens ${n} verschillende omkeringen`,
  cInversionsDetail: (n) => `${n} gebruikt.`,
  cStringSets: (n) => `Minstens ${n} verschillende snarensets`,
  cStringSetsDetail: (n) => `${n} gebruikt.`,
  cModulation: (key) => `Moduleert naar ${key}`,
  cModulationDetail: "Geef een deel een eigen toonsoort om te moduleren.",
};

const en: Dict = {
  tabQuests: "Quests",
  tabKeys: "Keys",
  tabPieces: "My pieces",
  tabSettings: "Settings",
  brand: "guitar",

  questsTitle: "Quests",
  keysTitle: "Keys",
  keysIntro:
    "Every key has a character of its own. These descriptions come from Schubart's classic 1806 list, which musicians still reach for.",
  statLight: "Light",
  statTension: "Tension",
  statWarmth: "Warmth",
  statWeight: "Weight",
  cosmetics: "Gear",
  locked: "locked",
  cosmeticsHint: "Finish quests to unlock hats, glasses and held items.",
  chordsInKey: "Chords",
  signatureLabel: "Key signature",
  sharpsWord: "sharps",
  flatsWord: "flats",
  noneWord: "none",
  relativeLabel: "Relative",
  relativeWhat: "The same seven notes, a different centre of gravity.",
  relativeWhy:
    "You play exactly the same chords, but you let a different chord feel like home. That is why it sounds darker without you learning anything new. The quickest way to change the colour of a piece.",
  parallelWhat: "Same tonic, different mode.",
  parallelWhy:
    "The home chord stays in the same place, but a few notes shift by a semitone. It sounds genuinely different while your hand barely moves. Plenty of songs switch between the two inside one verse.",
  sameNotes: "All seven notes are the same",
  changedNotes: (list) => `Changes: ${list}`,
  sharedChords: (list) => `Shared chords: ${list}`,
  parallelLabel: "Parallel",
  openChordsLabel: "Open chords",
  openChordsOf: (n) => `${n} of 7`,
  onGuitarLabel: "On guitar",
  guitarEasy: "sits easy, lots of open strings",
  guitarMedium: "fine, a few barre chords",
  guitarHard: "almost all barre chords",
  capoLabel: "Capo",
  capoTip: (fret, key) => `capo ${fret}, play in ${key}`,
  slotHat: "Head",
  slotEyewear: "Glasses",
  slotItem: "In hand",
  dragToTurn: "drag to turn",
  scrollToZoom: "scroll to zoom",
  viewSpirit: "Spirit",
  viewNeck: "Neck",
  viewPov: "From your lap",
  povHint:
    "The way you see your own guitar when you look down. Note that the low E sits at the top here, the other way round from a chord diagram. That is where most people trip up.",
  fretboard: "Neck",
  wholeKey: "whole key",
  cagedHint:
    "CAGED: five shapes that follow one another up the neck and overlap. Each band is a shape; click a letter to see only that position.",
  shapeWord: "shape",
  allShapes: "all shapes",
  pentatonic: "pentatonic",
  wholeScale: "whole scale",
  pentaHint:
    "Pentatonic leaves out two of the seven notes: the fourth and the seventh. Those two clash with the chords soonest, so what remains sounds right almost anywhere. That is why most CAGED diagrams show only five notes per octave.",
  bothLabel: "note + degree",
  rootNote: "root",
  degreeLabel: "degree",
  noteLabel: "note",
  showAs: "show",
  questsWith: (name) => `Quests with ${name}`,
  chooseCompanion: "Choose your companion",
  chooseCompanionHint: "Which key will you do this quest in? The character you pick belongs to that key.",
  chooseSecond: "And where are you heading?",
  chooseSecondHint: "This quest travels from one key to another. Pick the second.",
  companion: "Companion",
  change: "change",
  withCompanion: (a) => `with ${a}`,
  andThen: (b) => `to ${b}`,
  yourCompanion: "Your companion",
  pickAnother: "pick another character",
  inThisChord: "in this chord",
  pieces: (n) => `${n} ${n === 1 ? "piece" : "pieces"}`,
  questsIntro:
    "Every quest gives you a handful of constraints and nothing else. Write as many pieces under it as you like, nobody marks them.",
  back: "quests",

  why: "Why",
  remember: "Remember this",
  asked: "Required",
  theQuest: "The quest",
  reference: "Reference",
  workArea: "Your piece",
  earlier: "Written earlier",
  shapes: "Shapes",
  moreOnKey: (key) => `More on ${key}`,

  supply: (key) => `Supply in ${key}`,
  dragHint: "drag a card into a bar, or click one",
  pickChord: "Pick a chord",
  clearBar: "clear",
  untitled: "Untitled",
  writtenIn: "written in",
  verse: "Verse",
  chorus: "Chorus",
  newPart: "New part",
  addBars: "add four bars",
  removePart: "remove part",
  ownKey: "own key",
  partInKey: "this part in",
  addPart: "another part",
  lyrics: "Lyrics",
  lyricsHint: "Write your lines here. One line per bar reads best.",
  play: "Play",
  record: "Record",
  recording: "Recording",
  input: "Input",
  audioSettings: "Audio",
  audioHint:
    "Pick your interface and the channel you play on. Many interfaces have several inputs; without a choice you always record the first one.",
  inputChannel: "Channel",
  channelN: (n) => `Channel ${n}`,
  output: "Output",
  systemDefault: "System default",
  testLevel: "Connect and play to see the level.",
  goToSettings: "settings",
  monoNote: "One channel is recorded, in mono.",
  connect: "Connect",
  disconnect: "Disconnect",
  levelLabel: "Level",
  takesLabel: "Takes",
  noTakes: "No takes yet.",
  takeName: (n) => `Take ${n}`,
  deleteTake: "delete",
  playTake: "hear this take",
  nudgeEarlier: "ten milliseconds earlier",
  nudgeLater: "ten milliseconds later",
  nudgeHint: "How much comes off the start to make up for the recording delay.",
  takeElsewhere: "elsewhere",
  takeElsewhereHint: "This take was recorded on another computer and lives there.",
  latencyTitle: "Measure the delay",
  latencyHint: "What you play arrives later than the click you play to. That difference is taken off your takes so they sit where you played them. Measuring works if your output reaches your input: a cable from out to in, or simply speakers on with a mic open. You will hear a few short ticks.",
  latencyMeasure: "Measure the delay",
  latencyBusy: "measuring…",
  latencyMeasured: (ms) => `${ms} ms measured`,
  latencyGuessed: "not measured yet",
  latencyByHand: "or set it:",
  latencyForget: "forget the measurement",
  latencyFailed: "The ticks did not come back. Your output does not reach your input, or it was too quiet. Turn on your speakers with the mic open, or run a cable from out to in. Otherwise you can type the number yourself.",
  localAudio: "Takes on this computer",
  localAudioHint: "Your takes stay on the computer you played them on. Only where they belong is stored on the server, never the sound itself. On another computer you will see them but not hear them.",
  localAudioUsed: (mb) => `${mb} MB in use`,
  clearLocalAudio: "clear all",
  loop: "Loop",
  positionLabel: "Bar",
  partsTrack: "Parts",
  armTrack: "Record this track",
  disarmTrack: "Skip this track",
  removeTrack: "remove track",
  addTrack: "add track",
  trackN: (n) => `Track ${n}`,
  monitor: "Monitor",
  monitorHint: "Monitoring through speakers will feed back. Use headphones.",
  delayLabel: (ms) => `± ${ms} ms behind, plus the input on top`,
  delayHint: "Monitoring through the browser always lags. If your interface has direct monitoring, use that: it sends your guitar straight to your headphones with no detour through the computer.",
  inputShort: "In",
  inputPickHint: "One channel, or a pair if you want to record in stereo.",
  channelPair: (a, b) => `Channel ${a}-${b}`,
  gain: "Gain",
  gainHint: "How much to add. Double-click resets to zero. Louder lifts the noise with it.",
  mono: "1 channel",
  stereo: "2 channels",
  stereoHint: "Record one channel, or this one and the next together.",
  chordsTrack: "Chords",
  audioTrack: "Audio",
  rulerHint: "Drag across the bar numbers to make a loop.",
  lyricsOf: (name) => `Lyrics for ${name}`,
  countingIn: "counting in",
  recordHint: "Record. With no track armed, the first track is used.",
  noInput: "The input will not open. Check which input is selected in Settings.",
  inputOpenLabel: (n) => (n === 1 ? "input open · 1 channel" : `input open · ${n} channels`),
  inputClosed: "input closed",
  outputLabel: "Everything comes out of:",
  outputGone: "an output that is gone",
  useSystemOutput: "system default",
  loopOff: "Loop off",
  loopWhole: "whole piece",
  loopBars: (a, b) => (a === b ? `bar ${a}` : `bars ${a}–${b}`),
  loopThisPart: "loop this part",
  loopFromHere: "loop starts here",
  loopToHere: "loop ends here",
  loopHint: "In a loop every round gets its own take.",
  chordsAlong: "Chords along",
  lapCount: (n) => (n === 1 ? "1 round" : `${n} rounds`),
  takeLapName: (n, lap) => `Take ${n} · round ${lap}`,
  takeBars: (a, b) => (a === b ? `bar ${a}` : `bars ${a}–${b}`),
  compTitle: "Comping",
  compHint: "Pick per bar which take you keep. The others stay where they are.",
  compNoTakes: "Record something first, then you have something to pick from.",
  compPlay: "Play what you picked",
  compStop: "Stop",
  compClear: "clear picks",
  compAll: "all of this one",
  compEmpty: "Nothing picked yet.",
  barNumber: (n) => `${n}`,
  micDenied: "No access to the input. Allow microphone use in your browser.",
  stop: "Stop",
  tempo: "Tempo",
  metronome: "Click",
  countIn: "Count in",
  countInHint: "Four beats before it starts. Off means: straight in.",
  playPart: "play this part",
  newSheet: "New sheet",
  discard: "Discard",
  saved: "saved",
  saving: "saving…",
  nothingYet: "nothing down yet",
  secondVoice: "second voice",
  remove: "remove",
  dragToReorder: "Drag to reorder",
  removeBar: "Remove bar",
  triadsOnStrings: (set) => `Triads on strings ${set}`,
  fullShapes: "Full chord",
  shapeNames: { open: "open shape", eShape: "E-shape barre", aShape: "A-shape barre", dim: "diminished", compact: "compact shape" },
  notPlayable: "not playable",
  partialShape: "triad only, not the full chord",
  voices: (n) => `${n} notes`,

  roleRest: "home",
  roleMoving: "moving",
  roleTension: "tension",
  roleHint:
    "The same three notes each time, only in a different order. The lowest note decides how settled the chord sounds.",

  rootPosition: "root position",
  firstInversion: "1st inversion",
  secondInversion: "2nd inversion",

  major: "major",
  minor: "minor",

  piecesTitle: "My pieces",
  piecesEmpty: "Nothing written yet. Pick a quest and put down your first chord.",
  loosePiece: "loose sketch",

  settingsTitle: "Settings",
  language: "Language",
  languageHint: "Applies to the whole app, including the quest texts.",

  cKey: (key) => key,
  cMode: (mode) => mode,

  cIn: (key) => `In ${key}`,
  cInDetail: (key) => `Your piece is currently in ${key}.`,
  cContains: (parts) => `Contains ${parts}`,
  cContainsDetail: (missing) => `Still empty: ${missing}.`,
  cMinBars: (n) => `At least ${n} bars with chords`,
  cMinBarsDetail: (a, b) => `${a} of ${b} filled in.`,
  cDegrees: (list) => `Uses ${list}`,
  cDegreesDetail: (missing) => `Not used yet: ${missing}.`,
  cProgression: (seq) => `Contains ${seq} in a row`,
  cProgressionDetail: "That order is not in there yet.",
  cEndsOn: (where, numeral) => `${where} ends on ${numeral}`,
  cEndsOnDetail: (numeral) => `Currently ends on ${numeral}.`,
  cEndsOnEmpty: "No chords yet.",
  cLastSection: "Last part",
  cDiatonic: "Only chords from the key",
  cDiatonicDetail: (stray) => `Outside the key: ${stray}.`,
  cTriadLine: (n) => `Second voice in triads over at least ${n} bars`,
  cTriadLineDetail: (a, b) => `${a} of ${b} bars have a triad shape.`,
  cInversions: (n) => `At least ${n} different inversions`,
  cInversionsDetail: (n) => `${n} used.`,
  cStringSets: (n) => `At least ${n} different string sets`,
  cStringSetsDetail: (n) => `${n} used.`,
  cModulation: (key) => `Modulates to ${key}`,
  cModulationDetail: "Give a part its own key to modulate.",
};

export const DICTS: Record<Lang, Dict> = { nl, en };

export function isLang(v: string | undefined): v is Lang {
  return v === "nl" || v === "en";
}
