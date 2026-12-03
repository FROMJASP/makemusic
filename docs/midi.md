# Plan: MIDI en instrumenten

Stand: 3-12-2026. Jasper koos MIDI als volgende grote functie: het grootste wat OhMyDAW nog
mist om een volledige DAW te zijn. Stap 1 en 2 zijn af (app 0.39.0, daarna omgebouwd naar
één soort spoor). Stap 3 (instrument-plug-ins) is af in 0.43.0. Stap 4 (keyboard, live spelen, opnemen) en stap 5
(.mid importeren en exporteren) zijn af in 0.47.0.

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
- **Drumsporen bestaan niet meer als soort** (0.55.0): de drumkit is een instrument. Zie "Drums als
  instrument" hieronder.

## Drums als instrument (0.55.0)

Jasper (3-12-2026): geen aparte spoorsoorten, wat een spoor is volgt uit wat je ermee doet.

**Gekozen: patroonblokken blijven patroonblokken, naast MIDI-blokken op hetzelfde spoor.** Het
alternatief (een patroonblok als MIDI-blok met een stappenweergave) gooit weg wat een patroon is:
één patroon dat zich herhaalt en dat je op één plek aanpast, met swing per patroon. Bovendien zou het
geluid van oude projecten dan door een nieuwe weg gaan, en die moeten bit voor bit gelijk blijven.
Zo is het eenvoudiger en sterker:

- `Instrument` heeft drie soorten: `synth` (eigen instrument), `drums` (de eigen kit uit
  `drumSynth.ts`) en `plugin`. De pads en patronen staan zoals altijd in `TrackSpec.drums`, de blokken
  in `SongData.drumClips`.
- `instrumentOf`: een gekozen instrument; anders patroonblokken de kit, MIDI-blokken Keys; een spoor
  met `kind: "drums"` (van voor 0.55.0) is de kit. `playsKit` en `engineInstrument` (synth of plug-in)
  zeggen welk pad het geluid neemt.
- **Wat speelt wat.** Het instrument speelt alle blokken van het spoor:
  - de kit: patroonblokken, en MIDI-blokken via de GM-drummap (`noteHits`, `padForNote`). Het geluid
    rekent de bestaande code van de export uit (`scheduleDrums`, als stem in de motor, `kitStem`); de
    eigen regions van het spoor speelt de motor ernaast. Geen nieuwe geluidsweg.
  - de synth of een plug-in: MIDI-blokken, en patroonblokken als GM-noten (`drumNotes`, `trackNotes`
    in nativeSpec.ts): elke slag de noot van zijn pad (`Pad.note`, anders `GM_NOTE` van zijn klank:
    kick 36, snare 38, clap 39, hihat dicht 42 en open 46, lage tom 45, hoge tom 50, crash 49), 20 ms
    lang, aanslag = sterkte maal het volume van de pad. Gedempte pads sturen niets. Zo stuurt een patroon
    EZdrummer, Superior of een sampler aan. Export dan via de motor (`usesMidi`).
- **Oude projecten**: `adoptDrumKind` bij openen (EditWindow): `kind` weg, `instrument: { type: "drums" }`,
  een lege regions-lijst (oude takes zonder spoor komen er zo nooit op). De spec voor de motor is
  dezelfde als vroeger, veld voor veld (`verify:native`), de stemafdruk ook (dus geen nieuwe stem), en
  `verify:parity` heeft variant `drumoud` (zonder omzetten). Vingerafdruk van wat de motor voor het
  drumspoor krijgt: in de uitvoer van `verify:parity` (`drumspoor: spec ... stem ...`); de spec bleef
  `d0a0381b...`, de stem een van de waarden die Chromium ook vroeger gaf (offline renderen wisselt tussen
  een paar uitkomsten).
- **Scherm**: "+ New track" heeft geen Drum track meer. De kit kies je als instrument: de instrumentknop
  in de kop, rechtsklik in de kop (Instrument...), het insertmenu (ook in Mix en het losse Mix-venster) en
  de sequencer zelf. Kiezen op een spoor zonder sequencer maakt er een, met een eerste patroon als blok (over
  het hele stuk, of vanaf de cursor als er al iets staat), en opent de sequencer (in Mix zwevend). Een
  spoor met een sequencer heeft de patroonknop in de kop; dubbelklik op de baan maakt een patroonblok.
  Blokken op één baan overlappen niet, welke soort ook (`clipsIn`/`putClips` in EditWindow). Met een
  ander instrument toont de sequencer per pad de MIDI-noot (aan te passen) in plaats van pan en stemming,
  en geen "Patroon spelen" (dat zou de kit laten horen). De kit heeft geen ● en I: hij speelt niet live.
- **Nog niet**: de kit live spelen vanaf een keyboard (de kit zit niet in de motor), patronen voorluisteren
  met een plug-in, stemming en pan per pad naar een plug-in.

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
| 4 | MIDI-invoer van een keyboard (midir in de motor), meespelen en opnemen | af (0.47.0) |
| 5 | MIDI-bestanden importeren (.mid naar blokken) en een blok exporteren als .mid | af (0.47.0) |

## Stap 3: hoe het werkt

Het instrument is de bron van het spoor: de host krijgt per buffer een lijst noten (aan/uit met een
monsterpositie binnen de buffer) in een eigen vak van het gedeelde geheugen (`shm.rs`, VERSION 4)
en geeft stereo terug. De motor rekent de events uit de noten van het `Arrangement` (begin of eind
binnen deze buffer), en stuurt "alle noten uit" bij springen, een lusronde en stoppen. CLAP via
note-ports en `InputEvents`, VST3 via een eigen `IEventList`, AU via `MusicDeviceMIDIEvent` met
een offset; de scanner neemt AU `aumu` mee. De plug-in is het eerste vak van de keten (id
`inst:<spoor>`), zo werken bundels, PDC, export, vensters en toestand zoals bij effecten. Getest met
`--example instrument`: Surge XT als CLAP en VST3, Apple DLSMusicDevice als AU.

## Stap 4: hoe het werkt (0.47.0)

Code in `engine/src/midiin.rs`; scherm in `EditWindow.tsx` (zoek `midiTargetKey`, `saveMidiTakes`).

- **Invoer**: `midir` (MIT). `MidiInputs` opent elke ingang (elke 2 s kijkt de thread `ohmydaw-midi` of er
  een bij kwam). De callback van midir leest noten, sustain (CC 64) en alles uit (CC 120/123) en zet ze met
  een `Instant` in één ring; het slot daarvoor delen alleen de MIDI-threads. Een poort heeft een nummer zolang
  de motor draait. `engine_midi_inject` doet alsof een bericht van een ingang kwam (proeven).
- **Doel**: elk spoor met een instrument dat scherp staat (●) of meeluistert (I). Het scherm stuurt de lijst
  met `engine_midi_targets` (spoor-id en ingang, `TrackSpec.midiIn`, null is alle) en zet bij stilstand eerst
  het arrangement in de motor. De ingang kies je met rechtsklik op ● of I; Setup > Audio toont de ingangen
  met een lampje.
- **De uitgang leest de ring** (`Live::process`, elke buffer): een noot klinkt op het monster `B - leeftijd`
  in de buffer, dus altijd precies één buffer na het spelen (geen schommeling). Daarna het sustainpedaal
  (`Sustain`: loslaten met het pedaal in klinkt door tot het pedaal omhoog gaat), zodat alles verderop gewone
  noten ziet.
- **Eigen instrument**: stemmen in de uitgang zelf (64, de oudste valt weg), stateloos zoals synth.rs met een
  open lengte tot loslaten. Door fader, pan en master van het spoor, **niet door de inserts** (zoals
  meeluisteren); de meter van het spoor loopt mee. Vertraging: één buffer.
- **Instrument-plug-in**: de uitgang geeft (spoor, event) aan de rekenthread. Tijdens afspelen gaan ze in de
  events van het volgende blok (`Mixdown::live`, op monster 0, na de events van `InstPlan`); vertraging is de
  vooruitreken-marge plus een buffer (rond 25 ms). Bij stilstand rekent de rekenthread alleen de ketens van
  die sporen (`Player::render_live`, met de inserts erachter) in blokjes naar een eigen ring die de uitgang
  erbij mengt; eerst alles uit. Master-inserts doen bij stilstand niet mee.
- **Opnemen**: met `engine_midi_record(true)` schrijft de uitgang elke noot met de plek die je hoorde toen je
  hem speelde (de plek van de buffer plus het monster, min buffer en uitgangsvertraging) en de lusronde in een
  tweede ring; `assemble` maakt er noten van (los of opnieuw aangeslagen sluit, vastgehouden tot de plek van
  nu, een plek over de lusgrens hoort bij de vorige of volgende ronde). `engine_midi_take` geeft ze in
  monsters met de ingang. Proef met een virtuele poort: binnen 2 ms van waar je speelde.
- **Blok maken** (`recordedClip` in midi.ts): per scherp instrumentspoor de noten van zijn ingang, als één
  blok van het opnamebegin tot de hele maat na de laatste noot. **In een lus: alle rondes samen in één blok**
  (gekozen boven een blok per ronde: zo bouw je een patroon ronde voor ronde op, zoals Logic standaard doet;
  MIDI-takebanen hebben we nog niet). Wat eronder lag wordt bijgesneden (`placeClip`), zoals bij audio;
  undo zet het terug. Audio- en MIDI-sporen nemen tegelijk op.

## Stap 5: .mid (0.47.0)

`src/lib/smf.ts`: `readSmf` (formaat 0 en 1, running status, aan met 0 is uit, per kanaal en toets) geeft
noten in tellen; het tempo van het bestand doet niet mee, de tellen blijven (het projecttempo geldt). Een .mid
slepen op een spoor of via importeren (Mod+Shift+I): het eerste spoor met noten op dit spoor, elk volgend op
een nieuw instrumentspoor eronder met zijn naam. `writeSmf`: rechtsklik op een blok, "Export as .mid"
(formaat 0, 480 per kwart, tempo en naam erin).

## Nog niet

- Sustain en andere CC's (pitch bend, modwiel) als eigen data in een blok; nu wordt sustain bij opnemen
  omgezet in langere noten en gaan andere CC's niet naar plug-ins.
- Een toetsenbord op het scherm (`engine_midi_inject` bestaat al).
- MIDI-takebanen (een blok per lusronde om uit te kiezen), quantize bij opnemen.
- Live spelen door de inserts van het eigen instrument.

## Controles

- `verify:theory`: blokken knippen, noten binnen een blok, quantize, naar seconden.
- `verify:native`: een spoor met MIDI krijgt noten en een instrument, zonder MIDI niet; `adoptMidiKind`.
- `verify:parity` variant "midi": de motor tegen een onafhankelijke rekensom van dezelfde
  synthformule in JavaScript (alleen in de controle, niet in de studio); met een MIDI-blok op het
  drumspoor (de kit) en een patroonblok op een synthspoor (GM-noten). Variant `drumoud`: het drumspoor
  zonder omzetten.
- `verify:theory`: GM-drummap, noot naar pad, patroon als noten (met de hand uitgerekend).
- `verify:native`: oud drumspoor omgezet geeft dezelfde spec en afdruk; kit met regions; plug-in krijgt
  de slagen als noten.
- `.qa-out/site/drums.mjs`: kit kiezen in kop, sequencer en Mix; GM-noten; oud project openen.
- `cargo test`: synth in stukjes gelijk aan in een keer, geen tik bij begin en eind.
- `.qa-out/site/midi.mjs`: het scherm headless.
- `cargo test -p ohmydaw-engine midiin`: berichten, sustain, noten uit berichten, lusrondes, live stemmen, opnameplek.
- `cargo run --release -p ohmydaw-engine --example midi_live [-- plugin]`: de echte motor met een virtuele
  MIDI-poort (live bij stilstand, live tijdens afspelen, opnemen op de goede plek), met het eigen instrument of
  Surge XT.
- `.qa-out/site/midiin.mjs` (nagebootste motor: doelen, ingang kiezen, opnemen, Setup) en `.qa-out/site/smf.mjs`
  (.mid slepen en exporteren).
