# Tempo- en maatsoortwisselingen

Gebouwd op 3-12-2026 (app 0.51.0). Een project heeft niet meer één tempo en altijd 4/4, maar een
tempospoor en een maatsoortspoor zoals Pro Tools en Logic.

## Datamodel

- `SongData.bpm`: het tempo op maat 0 (zoals altijd).
- `SongData.tempos?: { bar, bpm, ramp? }[]`: wisselingen na maat 0, op een plek in maten (mag midden in
  een maat). `ramp`: het tempo loopt geleidelijk vanaf het vorige punt naar dit punt, rechtlijnig per
  kwartnoot (een sprong zonder).
- `SongData.meters?: { bar, num, den }[]`: maatsoorten op hele maten; zonder punt op 0 begint het in 4/4.
- Opruimen: `cleanTempos` en `cleanMeters` (op volgorde, binnen de grenzen, een per plek).
- Oude projecten hebben geen `tempos` en `meters` en rekenen precies zoals vroeger: `maat * 240 / bpm`,
  tot op het bitje (`TimeMap.constant`).

## De kaart

`src/lib/tempoMap.ts` (`TimeMap`, `timeMap(song)`), en dezelfde formules in `engine/src/tempo.rs`.

- Een plek in maten is een getal (2,5 is halverwege maat 3). Maten naar kwartnoten via de maatsoort
  (een maat is `num * 4 / den` kwartnoten), kwartnoten naar seconden via het tempo.
- Een ramp van `b0` met `k` bpm per kwartnoot: `t = 60 / k * ln((b0 + k q) / b0)`, terug
  `q = b0 (e^(k t / 60) - 1) / k`.
- `sec(bar)`, `bar(sec)`, `secBetween`, `barAfter`, `bpmAt`, `meterAt`, `quartersBetween`,
  `secOfQuarters`, `snap(pos, grid)` (raster 0,25 is een kwartnoot, ook in 6/8), `beatsIn`, `bbt`.
- De tijdlijn blijft lineair in maten: elke maat even breed, ook een 3/4-maat. Raster, tellen en
  tellers volgen de maatsoort.

## Wat ermee rekent

- **Regions** (`regions.ts`): elke functie krijgt een `RegionTime` (kaart plus snelheid per region),
  nooit een kaal tempo. `fileSec` en `barAfterFile` doen de omrekening. Een region duurt `length / rate`
  seconden op de tijdlijn; waar dat in maten valt zegt de kaart. Tape-stand: snelheid is
  `tempo op het begin van de region / tempo van de opname`, vast voor de hele region (binnen een
  tempowissel blijft hij die snelheid houden en dus niet op zijn maten).
- **Afspelen** in de browser: `scheduleRegion`/`playRegions` (een venster met `map` in plaats van
  `barDur`), `playBars` (klik per tel van de maatsoort, ronde-lengte via de kaart), drums, automation.
- **Motor**: regions, MIDI-noten en automation krijgt hij al in seconden (`buildSpec`). De klik en de
  plek in maten rekent hij zelf met `TempoMap` (`engine_set_tempo` stuurt `sections` voor de
  maatsoorten plus `tempos`; een app van voor 0.51.0 negeert `tempos` en speelt het tempo van elk deel
  vanaf zijn begin). Aftellen gebeurt in het tempo en de maatsoort van waar je begint
  (`Player::count_map`, zonder te alloceren).
- **Export** (`bounce.ts`, `engineBounce.ts`) en stems: dezelfde kaart; de export via de motor zet eerst
  de kaart.
- **Drums en MIDI**: de inhoud van een blok is in kwartnoten (een stap is een zestiende, een patroonmaat
  vier kwartnoten), dus in 3/4 loopt een 16-stappenpatroon over 4/3 maat. `offset` van een blok blijft in
  patroonmaten van vier kwartnoten (`contentShift` bij knippen en bijsnijden).
- **Opnemen**: `takeSegments` knipt via de kaart; opnemen, pre-roll en de lengte van een verse region
  volgen de kaart.
- **Export van de browser op hele monsters**: `scheduleRegion` legt het begin en de offset van een
  region op een heel monster, zoals de motor (`round(start * sr)`). Daarvoor speelde de export een region
  die tussen twee monsters begon sub-sample, en verschilde hij -42 dB van de motor bij elk tempo dat geen
  rond aantal monsters per maat geeft.

## Scherm

- Linialen **Tempo** en **Time signature** (`TempoRulers.tsx`), aan via rechtsklik op een liniaal of op
  het tempo in de balk. Dubbelklik zet een punt (vraagt het tempo met een vinkje voor de ramp, of de
  maatsoort), slepen verplaatst (op het raster, Alt vrij; maatsoorten per hele maat), dubbelklik of
  rechtsklik bewerkt, Alt-klik of rechtsklik wist. Het vaste punt op maat 0 is het begintempo.
- Een lijn in de tempoliniaal toont het verloop (sprongen en ramps).
- Rasterlijnen per maatsoort (`meterGrid`), drumblokken tekenen hun stappen via de kaart.
- Het tempoveld in de balk toont het tempo op de cursor; wijzigen (of TAP) zet het tempopunt dat daar
  geldt (of het begintempo).
- Templates bewaren `tempos` en `meters`.

## Controles

- `verify:theory`: blok "Tempo- en maatsoortwisselingen" (kaart met sprong en maatsoort, ramp, opruimen,
  regions, tape, drums, MIDI, tellers), alles met de hand uitgerekend; `verify-templates.ts`.
- `verify:native`: `takeSegments` in 3/4, region in seconden.
- `verify:parity` variant `tempo`: sprong, ramp, 3/4 en 7/8 onder regions, drums, automation en een
  MIDI-spoor (-96 dB).
- Motortests in `engine/src/tempo.rs` (zelfde kaart als het scherm, ramp, json van het scherm, zonder
  alloceren).
- Headless: `.qa-out/site/tempo.mjs`.

## Nog niet

- Een region die over een tempowissel loopt in tape-stand houdt de snelheid van zijn begin.
- De piano roll en het drumvenster tekenen hun eigen raster in kwartnoten zonder maatstrepen van een
  andere maatsoort.
- Tempo uit een `.mid`-bestand (alleen het eerste tempo wordt gelezen) en tempowisselingen bij het
  exporteren van een blok als `.mid`.
- Waveforms in een region over een tempowissel volgen de kaart; de golfvorm tijdens het slepen van een
  region (DOM-tekening) nog niet.
