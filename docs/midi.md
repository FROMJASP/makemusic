# Plan: MIDI-sporen met instrumenten

Stand: 3-12-2026. Jasper koos MIDI-sporen als volgende grote functie: het grootste wat
OhMyDAW nog mist om een volledige DAW te zijn. Stap 1 en 2 zijn af (app 0.37.0): MIDI-sporen,
piano roll en het eigen instrument in de motor. Stap 3 tot 5 staan nog open.

## Uitgangspunten

- **Alle geluid van een MIDI-spoor komt uit de motor.** De browserstudio krijgt geen
  nieuwe geluidsfuncties. Exporteren van een project met MIDI-sporen gaat dus via de
  motor (`BounceJob`, zoals bij plug-ins).
- **Het eigen instrument is stateloos.** Een noot is een zuivere functie van de tijd sinds
  zijn begin (FM met twee operators, envelope in formules). Geen toestand tussen buffers:
  springen, lussen, vooruit rekenen (stap 7) en werkthreads (stap 5) werken zonder extra
  moeite, en "in stukjes is hetzelfde als in een keer" geldt vanzelf.
- **Geen slot en geen allocatie in de audiothread.** Noten staan gesorteerd in het
  `Arrangement` (vooraf gebouwd); per buffer zoekt de motor met een binaire zoektocht
  welke noten klinken.

## Datamodel

- `TrackSpec.kind: "midi"`, met `TrackSpec.instrument`: het eigen instrument
  (`{ type: "synth", preset }`) of een plug-in (`{ type: "plugin", plugin, state }`).
- `SongData.midiClips[spoor]`: blokken op de tijdlijn (`start` en `bars` in maten,
  `offset` in tellen) met noten (`pitch` 0 tot 127, `start` en `length` in tellen vanaf het
  begin van de inhoud, `vel` 1 tot 127). Rekenwerk in `src/lib/midi.ts`, nagerekend in
  `verify:theory`. Undo gaat vanzelf: alles staat in `SongData`.
- `nativeSpec.ts`: `playedAs("midi")` is `"notes"`. De spec krijgt per spoor `notes` (in
  seconden) en `synth` of een plug-in als eerste insert-plek (`instrument`).

## Stappen

| # | Stap | Uitbrengen als |
|---|---|---|
| 1 | Datamodel, eigen synth in de motor (`engine/src/synth.rs`), spec, `verify:native`, parity-variant "midi" | samen met 2 |
| 2 | Scherm: "MIDI track" in het menu, clips met een mini-weergave van de noten, piano roll (zwevend of onderin) met tekenen, slepen, lengte, velocitybaan, raster en quantize, instrument kiezen in de spoorkop en de inspector, export via de motor | "MIDI tracks" |
| 3 | Instrument-plug-ins (CLAP, VST3, AU `aumu`) in de bestaande hosts: noten als events per buffer (sample-nauwkeurig) via het gedeelde geheugen, venster, `state`, PDC en export | "Instrument plug-ins" |
| 4 | MIDI-invoer van een keyboard (midir in de motor), meespelen en opnemen | later |
| 5 | MIDI-bestanden importeren (.mid naar clips) | later |

## Eigen synth

Twee operators FM, per preset een verhouding, een modulatie-index die uitsterft en een
ADSR in formules. Presets: Keys (elektrische piano), Bass, Pluck, Pad, Lead. Mono uit de
synth, daarna fader en pan van het spoor zoals een mono-region. Velocity met een kromme
(`(vel/127)^1.6`) en een vaste vulling zodat een akkoord van vier noten onder nul blijft.

## Instrument-plug-ins

Het instrument is de bron van het spoor: de host krijgt per buffer een lijst noten
(aan/uit met een monsterpositie binnen de buffer) in een vak van het gedeelde geheugen en
geeft stereo terug. Daarna de gewone inserts. De motor rekent de events uit de noten van het
`Arrangement` (begin of eind binnen deze buffer), ook bij lussen en springen (alle noten uit).

## Controles

- `verify:theory`: clips knippen, noten binnen een clip, quantize, naar seconden.
- `verify:native`: een MIDI-spoor krijgt noten en een instrument in de spec.
- `verify:parity` variant "midi": de motor tegen een onafhankelijke rekensom van dezelfde
  synthformule in JavaScript (alleen in de controle, niet in de studio).
- `cargo test`: synth in stukjes gelijk aan in een keer, geen tik bij begin en eind.
