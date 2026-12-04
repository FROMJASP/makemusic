# Arranger-spoor

Stand: 4-12-2026. Coördinator (namens Jasper): "Arranger-spoor zoals Studio One en Cubase: de delen als blokken op een
eigen baan. Slepen verplaatst het hele stuk tijd met alle inhoud, Mod-slepen kopieert, en weghalen sluit het gat."

## Hoe anderen het doen

| | Hoe | Slepen | Kopie | Weghalen |
|---|---|---|---|---|
| **Studio One** | Arranger Track: gekleurde blokken met namen boven de sporen | verplaatst het hele stuk met alle events, wat erna komt schuift op | Alt slepen (of Duplicate) | Delete haalt het stuk weg en sluit het gat |
| **Cubase** | Arranger Track met arranger-events en een "chain" (afspeelvolgorde) | events verplaatsen of in de chain zetten; "Flatten" maakt er echte tijd van | Alt slepen | weghalen uit de chain; met Flatten echt weg |
| **Logic** | Arrangement Markers (sinds 10.8): Intro, Verse, ... in een eigen baan | verplaatst alles in het stuk, ripple | Option slepen | Delete met ripple |

Cubase speelt een andere volgorde af zonder de tijdlijn te veranderen; dat is handig om te proberen, maar het zet een
tweede waarheid naast de tijdlijn. Studio One en Logic veranderen de tijdlijn zelf, en dat past bij hoe OhMyDAW werkt:
één tijdlijn, alles met undo. Probeersels krijgen een eigen plek in Scratch Pads (`docs/scratchpads.md`).

## Wat wij bouwen

- **Liniaal Arranger** (aan en uit zoals de andere linialen, rechtsklik op een liniaal): elk deel (`SongData.sections`)
  als blok in zijn kleur met zijn naam, even breed als zijn maten.
- **Slepen** naar een andere plek tussen de delen: het deel met alles erin verhuist. Een streep laat zien waar het
  landt, het blok volgt de muis. Regions, MIDI- en drumblokken, automation, tempo- en maatsoortwisselingen, akkoorden
  (die horen bij de maten van het deel) en notities met een plek gaan mee; wat over de rand van het deel hangt wordt
  geknipt. Eén undo-stap.
- **Cmd/Ctrl slepen** kopieert: het deel komt er nog een keer bij, met alles erin (nieuwe id's).
- **Weghalen** (rechtsklik > Delete section, of Delete na een klik op het blok): het stuk tijd gaat weg en wat erna
  komt sluit aan (`removeTime`).
- **Dubbelklik** hernoemt.

## Rekenwerk

`src/lib/arranger.ts`, zonder React, nagerekend in `scripts/verify-arranger.ts`:

- `sliceOf(d, a, b)`: alles in maat `a` tot `b` (bijgesneden regions en blokken, stukken automation, tempo- en
  maatsoortpunten met de waarde op het begin, notitieblokken met een plek), met plekken vanaf 0.
- `pasteSlice(d, slice, at)`: dat neerleggen in een leeg stuk tijd (gemaakt met `insertTime`), met het tempo en de
  maatsoort van het deel erin en die van daarna weer erachter.
- `moveSection(d, from, to, copy)`: knippen (`removeTime`) of niet, lege tijd maken op de doelplek
  (`insertTime` zonder maten), het deel zelf op zijn plek in de lijst, `pasteSlice`.
- `deleteSection(d, i)`: `removeTime` over het deel.

Video blijft staan (beeld volgt de klok, niet de delen). Tempo-ramps die over de rand van een deel lopen worden op de
rand afgebroken.

## Gebouwd (0.139.0)

Zoals hierboven, plus **Split here** (rechtsklik op een blok): een nieuw project heeft één deel van 16 maten, dus de
arranger moet ook delen kunnen maken; `splitSection` knipt het deel op die maat, het nieuwe deel krijgt de eerste vrije
naam (Section A, B, ...). Test: `.qa-out/site/arranger.mjs` (`DEVLOG=1`). Nog niet: een afspeelvolgorde zoals de chain
van Cubase (dat zou een tweede waarheid naast de tijdlijn zijn; zie Scratch Pads), een deel verslepen op andere sporen.
