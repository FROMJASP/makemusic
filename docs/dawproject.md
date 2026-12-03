# DAWproject importeren en exporteren

3-12-2026. DAWproject is het open uitwisselformaat van Bitwig (github.com/bitwig/dawproject,
MIT), dat ook Cubase (vanaf 14/15) en Studio One kennen. Een `.dawproject` is een zip met
`project.xml`, `metadata.xml`, het geluid en de toestand van plug-ins.

## Schema

DAWproject **1.0** (`Project.xsd` en `MetaData.xsd` uit hun repo, stand van 3-12-2026). Wat we
schrijven valideert tegen beide XSD's (`xmllint --schema Project.xsd project.xml`, nagelopen met
de rondgang uit de test en met het handgemaakte bestand). Hun XSD en code staan niet in onze repo:
we schrijven en lezen de XML zelf (`src/lib/dawproject.ts`, eigen kleine XML-lezer, zip via
`zipStore` en `fflate`).

## Waar

| | |
|---|---|
| Exporteren | titelmenu in Edit en Mix > Export as DAWproject…; macOS-menu File > Export as DAWproject… (`file:dawproject`). In de app kies je een map (`export_pick_folder`/`export_write`), de Finder toont het bestand; in de browser een download. |
| Importeren | Projects > Import…; macOS-menu File > Import DAWproject… (`file:importDaw`, ook buiten Projects: gaat naar `/studio?importDaw=1`); een `.dawproject` op Projects slepen. Een nieuw project in een projectmap (in de map van Location), het geluid in `Audio Files`; zonder mappen (browser, dev) in de browseropslag. |
| Na het importeren | een eigen dialoog: welke sporen, welk geluid ontbrak, welke plug-ins niet op deze computer staan, wat overgeslagen is. Open of Close. |

Code: `src/lib/dawproject.ts` (rekenwerk, zonder React en browser), `src/lib/dawprojectIO.ts`
(geluid ophalen, wegschrijven, project maken), `src/components/studio/DawprojectImport.tsx` (knop,
slepen, menu, samenvatting; ook `exportDawprojectNow`), teksten `src/i18n/dawproject.ts`. Rust:
`dawproject_open` in `src-tauri/src/projects.rs` (venster plus lezen; oudere apps vallen terug op
een bestandskiezer van de webview).

## Wat meegaat

| Onderdeel | Hoe |
|---|---|
| Sporen | `Track` met `Channel`; kleur als `#rrggbb`; stereo als `audioChannels="2"`. |
| Groepen | een groep is een `Track` met `contentType="tracks"`, `role="submix"` en de leden als geneste `Track`; hun kanaal heeft `destination` = de groep. Bij import: een geneste track of een `destination` naar een ander spoor wordt een groep. Onze groepen nesten niet: dieper genest gaat naar de bovenste groep (gemeld). |
| Aux | een spoor dat sends ontvangt en zelf niets speelt krijgt `role="effect"`. |
| Master | apart `Track` met `role="master"`: fader, inserts, automation. |
| Fader, pan, mute, solo | `Volume` lineair (0 dB = 1, max 2), `Pan` genormaliseerd (0..1, midden 0,5), `Mute`, `solo`. Bij import ook `unit="decibel"`. |
| Sends | `Send` met `destination`, `type` pre/post, `Volume`, `Pan`, `Enable`. |
| Audio-regions | `Clip` in tellen op de tijdlijn, inhoud in seconden: `playStart` = offset, `playStop` = offset + lengte, `fadeInTime`/`fadeOutTime` in seconden. Eigen gain: de inhoud staat in een `Lanes` met een `Points` met `expression="gain"` (lineair). |
| Elastisch, tape-stand | `Warps` (tellen tegen seconden van het bestand) om de `Audio`; `algorithm` polyphonic of rhythmic bij elastisch. Bij import wordt een warp met een ander tempo (of met `algorithm`) een elastische region; meer dan twee warps worden één tempo (gemeld). |
| MIDI-blokken | `Clip` met `Notes`; `playStart` = offset in tellen; `vel` en `rel` genormaliseerd (0..1). |
| Drumpatronen | als MIDI-noten (GM) in een clip per blok; de kit zelf als `State` (json) van een `Device` `ohmydaw.drums`. Bij ons terug als MIDI-blokken met de kit. |
| Instrumenten | plug-in als `ClapPlugin`/`Vst3Plugin`/`AuPlugin` met `deviceRole="instrument"`; eigen synth als `Device` `ohmydaw.synth.<preset>`. |
| Tempo en maatsoort | `Transport` (tempo en maatsoort op 0) plus `TempoAutomation` (hold of linear: een ramp) en `TimeSignatureAutomation`. Alles in tellen (kwartnoten). |
| Automation | `Points` per parameter (`Target parameter` = id van `Volume`, `Pan`, het send-`Volume` of een `RealParameter` van een eigen effect), punten lineair. Bij import wordt `hold` een sprong (twee punten). |
| Plug-ins met toestand | `ClapPlugin` (`.clap-preset`: de ruwe toestand), `Vst3Plugin` (`.vstpreset`: Steinbergs formaat met `Comp` en `Cont`; omgezet van en naar onze "OMV3"), `AuPlugin` (`.aupreset`: de ClassInfo-plist). `deviceID` is de CLAP-id, de VST3-klasse-id (32 hex) of ons AU-id. Bij import zoekt de app de plug-in op deze computer in de lijst van de laatste scan (id, anders naam); niet gevonden staat hij erin zonder pad en meldt de samenvatting hem. |
| Eigen effecten | EQ, compressor, gate en limiter als de generieke `Equalizer`, `Compressor`, `NoiseGate`, `Limiter` (zodat andere DAW's ze kunnen nabouwen), galm, delay, de-esser en ruisonderdrukking als `Device` met een `comment` (de notitie). Allemaal met `deviceVendor="OhMyDAW"`, onze parameters als `RealParameter` en de hele insert als json in `State`, zodat ze bij ons precies terugkomen (ook sidechain en ruisprofiel). Generieke effecten van een andere DAW worden zo goed als het kan onze EQ, compressor, gate of limiter. |
| Delen | `Markers` op het begin van elk deel; de lengte staat in `comment` ("4 bars"). Bij import worden markers delen; zonder lengte krijgt het laatste deel vier maten (en nooit minder dan wat erop staat). |
| Titel | `metadata.xml` `Title`. |

## Wat niet meegaat

- Bij export (gemeld in de melding na afloop): video, fase-omkering, transponeren van regions,
  bevroren sporen (gaan live), sidechain van plug-ins van anderen, externe MIDI-instrumenten,
  automation van plug-ins van anderen. Galm, delay, de-esser en ruisonderdrukking alleen als notitie
  voor andere DAW's. Niet in het formaat: toonsoort, akkoorden, comps en takebanen (alleen wat
  klinkt), verborgen takes, de studiostand (zoom, indeling).
- Bij import (gemeld in de samenvatting): VST2 en onbekende apparaten, clip launcher (scenes en
  slots), lussende clips (alleen de eerste ronde), noten in seconden, warps in tellen, automation
  van MIDI-expressies (CC, pitch bend), sends naar onbekende doelen, geneste groepen (platgeslagen),
  geluid buiten het bestand (`external="true"`) of dat ontbreekt.
- Geluid gaat zoals het is mee. Bij import wordt flac, mp3 en aiff een wav van 24 bit (de motor
  leest wav); lukt dat niet, dan blijft het bestand zoals het was.
- Alles gaat door het geheugen (zip in één keer). Voor projecten van enkele GB is een versie in Rust
  die van schijf streamt beter; nog niet gebouwd.

## Testen

- `pnpm verify:theory` draait `scripts/verify-dawproject.ts`: XML-lezer, wav-kop, vstpreset heen en
  terug, de rondgang (groep met leden, aux, sends pre/uit, regions met offset, fades, gain en
  elastisch, MIDI met offset, eigen effecten, CLAP- en VST3-toestand, automation op volume, pan,
  send, EQ en master, tempo met ramp, maatsoortwissel, mute en solo) en een handgemaakt bestand in
  de vorm van Bitwigs eigen voorbeelden (`DawProjectTest.java`: lineair volume, genormaliseerde pan,
  `Warps`, raw seconds met `playStart`, generieke compressor, VST3-instrument met `.vstpreset`,
  VST2, extern bestand, CC-automation, hold-automation, markers). Hun repo heeft geen kant-en-klare
  `.dawproject`; die maken hun Java-tests pas bij het bouwen (Java staat niet op de Mini).
- `.qa-out/site/dawproject.mjs`: in Chromium op Projects importeren, de studio openen, via het
  titelmenu exporteren en de download in Node nalezen (`dawproject-check.ts`).
- Nog niet nagelopen: openen in Bitwig, Cubase of Studio One zelf.

## Licentie

Het formaat en de referentie-implementatie van Bitwig zijn MIT (Copyright (c) 2020 Bitwig). We
gebruiken hun code en XSD niet; zip lezen gaat via `fflate` (MIT).
