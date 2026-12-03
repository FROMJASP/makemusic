# makemusic: wat er nodig is

Doel: iemand die nog niets van muziektheorie weet, leert het door met echte
liedjes te werken. Twee routes die op elkaar aansluiten:

1. **Ontleden**: een liedje dat je mooi vindt uit elkaar halen. Welke
   toonsoort, welke akkoorden, welke greep, welke tekst, en dan zelf naspelen.
2. **Maken**: een eigen stuk of een cover opnemen, met meerdere sporen,
   instrumenten en zang.

Alles wat de app over muziek zegt moet kloppen. Daarom draait elke theorie-
wijziging tegen `pnpm verify:theory`, met verwachte waarden die met de hand zijn
uitgeschreven.

## Wat er al staat (28-11-2026)

De app is een DAW in de stijl van Pro Tools; de figuurtjes en het perkament zijn
weg. Alles hieronder werkt en is headless getest; het rekenwerk staat in
`pnpm verify:theory`.

| Onderdeel | Staat |
|---|---|
| Theorie-kern: toonsoorten, spelling, trappen, transponeren | werkt, gecontroleerd |
| Hals, CAGED, open grepen, barrévormen, triads | werkt, gecontroleerd |
| Accounts: inloggen, eigen projecten | werkt |
| Dashboard: nieuw project, recente projecten, challenges | werkt |
| Edit-venster: rulers, akkoorden typen, delen, tekst, toonsoort, tempo | werkt |
| Opnemen via de browser: sporen, loop, takes, comp, latency gemeten | werkt |
| Regions: knippen, bijsnijden, verschuiven, fades, crossfades, volume | werkt |
| Audio importeren (kopie in het project), ontbrekende audio terugzetten | werkt |
| Drumsporen: sequencer, grooves, eigen klanken | werkt |
| Mix-venster: faders, pan, meters, inserts met vijf effecten, master | werkt |
| Exporteren: WAV 16/24 bit, stems in een zip | werkt |
| Sneltoetsen: sets, templates van vijf DAW's, mapping-stand | werkt |
| Workspaces (hoe de studio eruitziet) en projecttemplates (wat erin zit: sporen, routing, plug-ins), ook op het account | werkt |
| Tools: stemapparaat, triad-trainer; Setup: motor, voorkeuren | werkt |
| Desktop-app met updater; scherm meldt een nieuwe versie | werkt |

## Wat nog moet, in deze volgorde

1. **Opnemen via de motor in de desktop-app.** Nu neemt de studio op via de
   browser: gecomprimeerd (webm/opus) en met de vertraging van de browser. De
   Rust-motor kan het al verliesvrij (WAV), met de kleinste buffer en ASIO; de
   studio moet er in de desktop-app doorheen. Vraagt een nieuwe desktop-versie
   en een test met een echte geluidskaart.
2. **Automatie en sends.** Volume en pan over de tijd (lijnen met punten op een
   spoor), en sends naar een gedeelde reverb- of delaybus.
3. **Tempo- en maatsoortwisselingen** in de studio (de motor kan het al), en
   audio die het tempo volgt (warp).
4. **Instrumenten en MIDI.** Een pianorol, een bas- en een toetsenklank, MIDI-
   invoer van een keyboard of drumpad, en "zet een baslijn onder deze
   akkoorden".
5. **Projecten op schijf** in de desktop-app (een echte map per project, zoals
   een Pro Tools-sessie), back-ups en versies, Opslaan als.
6. **Grotere bewerkingen.** Meerdere regions tegelijk kiezen, kopiëren,
   dupliceren, verschuiven met de pijltjes, het lusbereik slepen in de liniaal.
7. **Notatie en tab** naast de opname (alphaTab).
8. **De liedjesspeurtocht** (titel en artiest, tekst via LRCLIB, toonsoort en
   akkoorden zelf vinden, Spotify in een lus, GetSongBPM als hint).
9. **Gehoortraining**, en de triad-challenges terug (een tweede partij in
   triads invoeren in de studio).
10. **Account**: wachtwoord vergeten (vraagt een maildienst) en inloggen met
    Google.

## Oudere inventaris (voor de DAW)

## Wat er ontbreekt

### A. Fundament (eerst, anders bouw je op zand)

- **Akkoordmodel volledig en correct.** Nu kent hij alleen majeur, mineur,
  verminderd, overmatig en sus, plus "er zit een 7 in". Gevolg: Cmaj7 krijgt
  een Bb, `AM7` wordt Am7, `Cadd9` krijgt een septiem en een maj7 heet in de
  trapanalyse `I7`. Nodig: elk akkoord als lijst intervallen (6, 7, maj7, m7,
  m7b5, dim7, add9, 9, 11, 13, sus, power chord, alteraties).
- **Grepen voor septiemakkoorden**, en nooit een triad-greep tonen alsof het
  het hele akkoord is.
- **Controle die zichzelf bewaakt**: voor elke greep van elk akkoord moet wat er
  klinkt precies de akkoordtonen zijn.

### B. Oefenen (los te gebruiken, ook zonder liedje)

- **Stemapparaat**: microfoon luistert en zegt hoeveel cent je ernaast zit, en
  hij speelt de toon zelf af om op het gehoor te stemmen. Stemmingen:
  standaard, drop D, D-standaard, half omlaag, open G, open D, DADGAD, open E,
  drop C. Plus A4 instelbaar (440 standaard).
- **Triad-trainer**: waar liggen de drieklanken op de hals, per snarenset en
  omkering, met een quiz ("waar is de 1e omkering van F op snaren 2-3-4?").
- **Noten op de hals leren**: een noot tonen, jij wijst hem aan.
- **Intervallen en gehoor**: horen wat een terts of kwint is, herkennen van
  majeur en mineur, van I-IV-V.

### C. Ontleden van een bestaand liedje

| Wat | Hoe | Haalbaar? |
|---|---|---|
| Liedje zoeken en kiezen | Spotify (je eigen bibliotheek, recent gespeeld) of gewoon titel plus artiest | ja |
| Meeluisteren tijdens het ontleden | Spotify Web Playback SDK in de browser, met terugspoelen en een stuk in lus | ja, alleen met Premium |
| Toonsoort en tempo | GetSongBPM API (gratis, link terug verplicht) | ja, als startpunt |
| Toonsoort uit Spotify | De "audio features" zijn sinds nov 2024 dicht voor nieuwe apps | nee |
| Akkoorden automatisch | Geen open API (Chordify en Ultimate Guitar hebben er geen) | nee via API |
| Akkoorden uit eigen audiobestand | In de browser analyseren (chroma plus sjablonen) | ja, als hulp, nooit als waarheid |
| Tekst, ook gesynchroniseerd | LRCLIB: gratis, geen sleutel, LRC met tijden | ja |

Belangrijk inzicht: Spotify laat de app niet bij het geluid zelf (DRM). We
kunnen dus niet "uitrekenen" wat er speelt. Dat is ook niet erg: zelf
ontdekken is de les. De app wordt een **speurtocht**:

1. Speel het refrein in lus.
2. Zoek de grondtoon: de app speelt een bromtoon, jij schuift tot het rust
   geeft. Dat is je tonica.
3. Majeur of mineur? De app laat beide horen boven het liedje.
4. Welke akkoorden? Je kiest uit de zeven van die toonsoort, de app speelt ze
   mee, je hoort welke past.
5. Welke greep? Open, barré of een triad hoog op de hals, met het geluid erbij.
6. Tekst eronder met de akkoorden op de juiste lettergreep.

GetSongBPM mag hierbij hint zijn ("volgens GetSongBPM staat dit in Em"), en je
controleert het zelf met je oren.

Spotify-voorwaarden sinds februari 2026: een app in ontwikkelmodus werkt alleen
met Premium en voor maximaal vijf testgebruikers. Voor iets publieks moet je
extended access aanvragen. Dus: Spotify is een fijne extra, nooit de enige weg
in. Titel plus artiest moet altijd werken, met YouTube of je eigen bestand als
afspeelbron.

### D. Maken en opnemen

- Akkoordspoor speelt al mee; nodig zijn **meer klanken** (piano, bas, simpele
  drums) zodat een cover klinkt als een band.
- **Zangspoor** met de tekst ernaast in beeld tijdens opnemen.
- **Mixen**: volume en pan per spoor, solo en mute.
- **Exporteren** naar wav.

### E. Spel en voortgang

- Uitrusting vrijspelen (de slots staan er al).
- Een kaart met "gebieden" (hals, gehoor, toonsoorten, liedjes) waar je sterren
  verdient.
- Inspiratie uit specialforce (game-gevoel, geluidseffecten, beloningen) en
  1plek (opbouw van schermen); wordt meegenomen bij het herontwerp.

## Bijgesteld na feedback (2026-11-28)

- Jasper heeft Spotify Premium: afspelen en lussen in de app kan.
- Teksten: LRCLIB als begin, maar zelf schrijven en aanpassen moet altijd kunnen,
  ook voor eigen liedjes zonder bestaande tekst.
- GetSongBPM is een voorstel, geen waarheid. Gebruikers kunnen het aanpassen.
- Samen uitvogelen: je ziet of iemand een liedje al heeft uitgezocht, met
  stemmen en bronnen per waarde.
- De app wordt omgebouwd tot een echte DAW plus notatie plus tab. Zie
  `docs/architectuur.md` voor de opzet en de volgorde.

Al gebouwd: het akkoordmodel, het stemapparaat en de triad-trainer.
