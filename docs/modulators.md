# Modulatoren

Stand: 4-12-2026. Coördinator (namens Jasper): "Modulatoren zoals Bitwig: LFO en envelope op elke knop die automation
kan, met hetzelfde touch-pad (useAutoValue). Motor en export moeten gelijk blijven: verify:parity."

## Hoe anderen het doen

| | Hoe |
|---|---|
| **Bitwig** | modulatoren per apparaat (LFO, ADSR, Steps, ...), toewijzen door de modulator te kiezen en dan een knop te draaien; elke knop kan meer bronnen hebben |
| **Ableton** | LFO en Envelope Follower als Max for Live-apparaten ("Map" en dan een knop aanklikken) |
| **Logic** | Modulator MIDI-plug-in, LFO's in de eigen instrumenten |
| **Cubase** | modulatoren per spoor (sinds 13): LFO, envelope follower, shaper, macro |

## Wat wij bouwen

- **Venster Modulators** (View, Mod+Alt+M): "+ LFO" of "+ Envelope", dan een knop aanraken: fader, pan, een send, een
  schuif in een effectvenster, ook in het losse Mix-venster. Elke knop die automation kan meldt zich met
  `useAutoValue` en de touch-probe (`autoLive.ts`), dezelfde weg als MIDI learn en "automation volgt aanraking".
- **LFO**: vorm (sinus, driehoek, blok, zaag omlaag en omhoog), snelheid in maten (4 maten tot 1/16), diepte in de eenheid
  van de knop (negatief keert om), fase.
- **Envelope**: herhaalt elke n maten (1/16 tot 4 maten): opkomen en wegsterven in ms, diepte. Voor pompen en gaten op de
  maat. Een envelope die op noten start (zoals in Bitwig) komt later.
- Modulatie komt bovenop de automation-lijn als die er is, anders bovenop de stand van de knop, begrensd op wat de knop
  kan. Per spoor en op de master, bewaard in het project (`TrackSpec.mods`, `mix.masterMods`), met undo.

## Hoe: één rekensom, overal gelijk

`withModulators(song)` (`src/lib/modulators.ts`) zet alle modulatoren om in automation-punten (64 per ronde of
herhaling, de aanzet van een envelope precies, de punten van de lijn erbij, hoogstens 40.000 per lijn). Dat stuk gaat
naar de motor (`buildSpec`), de export (`render` in bounce.ts) en de stems (`renderStem`). Die rekenen automation al
gelijk (verify:parity), dus de modulatie ook: variant `mod` in `verify:parity` (LFO op pan, envelope op volume, LFO op
een EQ-frequentie bovenop een lijn, LFO op de master). Stem- en freeze-afdrukken kennen de modulatoren. Geen
motorwijziging.

In de knop zien hoe hij beweegt kan sinds 0.148.0: `setModLanes` in autoLive.ts krijgt de lijnen met de modulatie erin
(alleen om te tonen, `modDisplay` in EditWindow, opnieuw alleen als het project verandert); `displayOf` neemt die voor de
echte lijn, `consumes` kijkt alleen naar de echte lijnen, dus slepen zet nog steeds de eigen stand van de knop. Het
losse Mix-venster sinds 0.203.0 ook: elke strook krijgt naast `lanes` de lijnen om te tonen (`RemoteStrip.shown`, met
modulatoren en VCA's) en wat de VCA's bij het volume optellen (`vca`); RemoteMix geeft ze aan `setModLanes` en
`setVcaOffsets`. Daarvoor stonden gemoduleerde knoppen daar stil. Test: `.qa-out/site/modremote.mjs`; de fader die een
envelope volgt staat in `.qa-out/site/modulators.mjs`.

Nog niet: een envelope op noten of op het geluid van een spoor (follower), modulatoren
op instrument-plug-ins van anderen, het afspelen in de browser zonder app (de browserstudio krijgt geen nieuwe
geluidsfuncties).

## Gebouwd (0.147.0)

Zoals hierboven. Gemeten: `verify:parity` variant `mod` -94 dB (motor tegen export), `scripts/verify-modulators.ts`,
headless `.qa-out/site/modulators.mjs`.
