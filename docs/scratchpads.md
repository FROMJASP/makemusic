# Scratch Pads

Stand: 4-12-2026. Coördinator (namens Jasper): "Scratch Pads (Studio One): een tweede tijdlijn naast het stuk om ideeën
te proberen, en stukken heen en weer zetten."

## Hoe anderen het doen

| | Hoe |
|---|---|
| **Studio One** | Scratch Pads: rechts naast het stuk een eigen tijdlijn op dezelfde sporen, met eigen maat 1. Meer pads per stuk, elk met een naam. Events heen en weer slepen; afspelen speelt de pad. Ideeal voor een andere versie van een refrein. |
| **Cubase** | Geen pads; wel "Versions" van een project en de arranger-chain om andere volgordes te proberen. |
| **Logic** | Alternatives (sinds 10.x): een tweede (derde ...) versie van het hele project, wisselen in File > Alternatives. Takes en Live Loops voor ideeën. |
| **Ableton** | De Session View: clips los van de tijdlijn, slepen naar het Arrangement. |

## Wat wij bouwen

Een pad is een eigen stel inhoud op dezelfde sporen: regions, MIDI- en drumblokken en delen (met akkoorden). Tempo,
maatsoort, sporen, inserts, automation en mixer zijn van het hele project.

- **Tabs boven de linialen**: Song, Pad 1, Pad 2 ... en +. Een klik wisselt wat de tijdlijn toont en speelt. Het
  hele Edit-venster werkt dan op de pad: knippen, opnemen, MIDI, razor, arranger, tijd invoegen. Wisselen is een
  undo-stap.
- **Een pad maken** (+ of commando New scratch pad): leeg, één deel van 8 maten.
- **Heen en weer**: in het regionmenu (en het blokmenu) "Copy to" met de andere plekken (Song of een pad): de gekozen
  stukken komen daar op dezelfde maat. Met de stukken verplaatsen kan door daarna weg te halen.
- **Rechtsklik op een tab**: hernoemen, dupliceren, weghalen (rode vraag; het geluid blijft in het project).
- Exporteren en freeze werken op wat er nu te zien is; de tab van een pad licht op zodat je dat ziet.

## Hoe

Eén plek voor de waarheid: wat getoond wordt staat in de gewone velden (`regions`, `midiClips`, `drumClips`,
`sections`), de rest in `SongData.pads` (de song zelf als pad met id `song` zolang een pad open is) en
`SongData.padActive`. Wisselen ruilt die vier velden om (`switchPad`), dus alle bestaande code (motor, export,
afspelen, opslaan met PATCH) werkt zonder aanpassing. Rekenwerk zonder React in `src/lib/scratchPads.ts`, nagerekend
in `scripts/verify-scratchpads.ts`.

## Gebouwd (0.141.0)

Zoals hierboven. "Copy to" staat in het regionmenu en het menu van MIDI-blokken (nog niet van patroonblokken). Een pad
maken kan ook via rechtsklik op een liniaal en het commando New scratch pad (Edit-menu van macOS, geen standaardtoets).
De tabs verschijnen pas als er een pad is. Wisselen stopt het afspelen. Automation, tempo en mixer zijn gedeeld: een pad
speelt met de automation van de song. Test: `.qa-out/site/scratchpads.mjs` (`DEVLOG=1`).
