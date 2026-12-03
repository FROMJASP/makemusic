# Plan: MIDI en instrumenten

Stand: 3-12-2026. Jasper koos MIDI als volgende grote functie: het grootste wat OhMyDAW nog
mist om een volledige DAW te zijn. Stap 1 en 2 zijn af (app 0.39.0, daarna omgebouwd naar
één soort spoor). Stap 3 (instrument-plug-ins) is af in 0.43.0. Stap 4 en 5 staan nog open.

## Eén soort spoor, zoals REAPER

Jasper (3-12-2026): "wat voor soort track het is wordt bepaald door wat jij als gebruiker ermee
doet. Dus als je een vst instrument laadt dan is het een instrument track, heb je er alleen
audioplugins op is het audiotrack".

- Er is geen MIDI-spoorsoort. Een gewoon spoor kan audio-regions én MIDI-blokken hebben.
- Een instrument staat vooraan in de keten (`TrackSpec.instrument`): het eigen instrument of
  (stap 3) een instrument-plug-in. Het speelt de MIDI-blokken; het geluid van de regions komt
  erbij. Daarna de gewone inserts, fader en pan.
- `instrumentOf(spoor, project)`: het gekozen instrument; zonder keuze maar met MIDI-blokken het
  eigen instrument (Keys); anders null, en dan is het een audiospoor.
- "+ New track" blijft een gewoon spoor. Een MIDI-blok maken (dubbelklik op een lege plek in de
  baan) of een instrument kiezen (bovenaan het insert-menu, of de instrumentknop) maakt er
  vanzelf een instrumentspoor van.
- De kop toont wat er op het spoor zit: met een instrument de instrumentknop (gestreept zolang het
  vanzelf het eigen instrument is, zonder uitlegtekst) en de piano-rollknop; zonder instrument de
  audio-ingang en de opnameknoppen zoals altijd. Met stap 4 krijgt een instrumentspoor een
  MIDI-ingang en weer opnameknoppen.
- Projecten uit 0.39.0 met `kind: "midi"` worden bij openen een gewoon spoor met een instrument
  (`adoptMidiKind`).
- **Drumsporen** blijven voorlopig zoals ze zijn (eigen sequencer en patroonblokken). Later kunnen
  ze opgaan in dit model: de drumsynth wordt een instrument (`drumSynth` naar de motor, een pad per
  toonhoogte zoals GM-drums) en een patroonblok een MIDI-blok met een stappenweergave in de piano
  roll. Pas doen als instrument-plug-ins werken, zodat een drum-plug-in hetzelfde pad volgt.

## Uitgangspunten

- **Alle geluid van MIDI komt uit de motor.** De browserstudio krijgt geen nieuwe
  geluidsfuncties. Exporteren van een project met MIDI gaat via de motor (`BounceJob`).
- **Het eigen instrument is stateloos.** Een noot is een zuivere functie van de tijd sinds zijn
  begin (FM met twee operators, envelope in formules). Springen, lussen, vooruit rekenen (stap 7
  van zware-sessies) en werkthreads (stap 5) werken zonder extra moeite.
- **Geen slot en geen allocatie in de audiothread.** Noten staan gesorteerd in het `Arrangement`;
  per buffer zoekt de motor met een binaire zoektocht welke noten klinken.

## Datamodel

- `SongData.midiClips[spoor]`: blokken (`start`, `bars`, `offset` in maten, zoals drumblokken) met
  noten (`pitch` 0 tot 127, `start` en `length` in tellen vanaf het begin van de inhoud, `vel` 1 tot
  127). Rekenwerk in `src/lib/midi.ts`, nagerekend in `verify:theory`. Undo gaat vanzelf.
- In de spec van de motor heeft een gewoon spoor naast `regions` ook `notes` (seconden) en
  `instrument`, alleen als `instrumentOf` iets geeft.

## Stappen

| # | Stap | Stand |
|---|---|---|
| 1 | Datamodel, eigen synth in de motor (`engine/src/synth.rs`), spec, `verify:native`, parity-variant "midi" | af (0.39.0) |
| 2 | Scherm: MIDI-blokken met een mini-weergave, piano roll (tekenen, slepen, lengte, velocitybaan, raster, quantize, onderin of los), instrument kiezen, export via de motor | af (0.39.0), daarna één soort spoor |
| 3 | Instrument-plug-ins (CLAP, VST3, AU `aumu`) in de bestaande hosts: noten als events per buffer (sample-nauwkeurig) via het gedeelde geheugen, venster, `state`, PDC en export | af (0.43.0) |
| 4 | MIDI-invoer van een keyboard (midir in de motor), meespelen en opnemen | open |
| 5 | MIDI-bestanden importeren (.mid naar blokken) | open |

## Stap 3: hoe het werkt

Het instrument is de bron van het spoor: de host krijgt per buffer een lijst noten (aan/uit met een
monsterpositie binnen de buffer) in een eigen vak van het gedeelde geheugen (`shm.rs`, VERSION 4)
en geeft stereo terug. De motor rekent de events uit de noten van het `Arrangement` (begin of eind
binnen deze buffer), en stuurt "alle noten uit" bij springen, een lusronde en stoppen. CLAP via
note-ports en `InputEvents`, VST3 via een eigen `IEventList`, AU via `MusicDeviceMIDIEvent` met
een offset; de scanner neemt AU `aumu` mee. De plug-in is het eerste vak van de keten (id
`inst:<spoor>`), zo werken bundels, PDC, export, vensters en toestand zoals bij effecten. Getest met
`--example instrument`: Surge XT als CLAP en VST3, Apple DLSMusicDevice als AU.

## Stap 4: ontwerp (nog te bouwen)

- **Invoer**: `midir` (MIT) in de motor, alle MIDI-ingangen open (later een keuze onder Setup >
  MIDI). De callback van midir zet berichten met een tijdstempel in een `rtrb`-ring; geen slot.
- **Doel**: het spoor dat scherp staat (of anders het geselecteerde instrumentspoor) krijgt de live
  noten. Een instrumentspoor krijgt daarvoor weer een opnameknop en I (meeluisteren); de ingang is
  "MIDI: alle" of een gekozen poort.
- **Ook bij stilstand spelen**: het afspelen rekent vooruit (stap 7 van zware-sessies) en draait niet
  als het transport stilstaat. Live spelen hoort daarom op het live pad naast meeluisteren, zoals
  `Audition` bij Always recording: een eigen klok van de uitgang. Voor het eigen instrument is dat
  eenvoudig (stateloos: een live noot is begin plus, na loslaten, een eind; `Preset::sample` met een
  open lengte). Voor een instrument-plug-in: een tweede vak met dezelfde plug-in alleen voor live
  spelen kost dubbel; beter is dat het vak van de keten ook bij stilstand een verzoek per buffer
  krijgt (alleen live events, stilte in) en de uitgang dat erbovenop mengt.
- **Tijdens afspelen** gaan live noten mee in de events van `InstPlan` (op monster 0 van het
  eerstvolgende blok; vertraging is de vooruitreken-marge plus de buffer, meten en zo nodig het
  blok voor dat spoor kleiner).
- **Opnemen**: de rekenthread zet elke live noot met zijn plek op de tijdlijn (het monster van wat
  je hoort, zoals `Meta` bij audio-opname) in een tweede ring; een gewone thread verzamelt. Na stop
  haalt het scherm de noten op (`engine_midi_take`) en maakt er een MIDI-blok van op het spoor
  (lus: per ronde een blok, of samenvoegen). Count-in en pre-roll zoals bij audio.
- **Controles**: `cargo test` voor de omzetting van berichten naar noten (aan zonder uit, dubbel aan,
  sustain-pedaal later), een voorbeeld met een nagebootste invoer, en een headless test met een
  nagebootste `engine_midi_take`.

## Controles

- `verify:theory`: blokken knippen, noten binnen een blok, quantize, naar seconden.
- `verify:native`: een spoor met MIDI krijgt noten en een instrument, zonder MIDI niet; `adoptMidiKind`.
- `verify:parity` variant "midi": de motor tegen een onafhankelijke rekensom van dezelfde
  synthformule in JavaScript (alleen in de controle, niet in de studio).
- `cargo test`: synth in stukjes gelijk aan in een keer, geen tik bij begin en eind.
- `.qa-out/site/midi.mjs`: het scherm headless.
