# Freeze, bounce in place en audio bewerken

Drie dingen die elke DAW heeft (3-12-2026, app 0.53.0). Alles rekent de motor; de browserstudio
krijgt er niets bij. Het origineel blijft altijd staan.

## Freeze

Een spoor met inserts, een instrument of een drumkit wordt vooraf uitgerekend tot een take. De motor
speelt die in plaats van de keten, zodat plug-ins en effecten niet meer rekenen.

- **Rekenen**: `engine_render_take` (src-tauri) met `BounceJob::run_tap`: een eigen speler met eigen
  effecten en plug-ins in offline-stand, zoals de export, maar de uitkomst is niet de mix: de `Mixdown`
  vangt het spoor op in `route()` (`Mixdown::tap`, `TapRec`), dus na de inserts en het instrument en
  vóór fader, pan en sends. Mono gebleven geeft een mono take; werd het stereo (galm, plug-in), dan
  stereo met het mono deel links en rechts erbij (`edit::tap_channels`). Dezelfde plek in de keten
  waar het spoor live langskomt, dus dezelfde PDC en hetzelfde mono/stereo-gedrag.
- **Wat de motor krijgt**: `tapSpec` (nativeSpec.ts): alleen dat spoor, 0 dB, midden, zonder groep,
  sends, volume- en panlijn, een lege master. Van maat 0 tot het eind plus `FREEZE_TAIL` (5 s).
- **Afspelen**: `TrackSpec.freeze` (`takeId`, `key`, `seconds`). `buildSpec` geeft een bevroren spoor één
  ruwe region vanaf 0 (`raw`, niet afgerond) zonder inserts, instrument en noten; fader, pan, fase,
  volume- en panlijn, groep en sends blijven live. Een bevroren drumspoor heeft geen stem nodig.
- **Geldig zolang de afdruk klopt**: `freezeKey` hasht regions, comps, MIDI- en drumblokken, de kit,
  inserts met hun lijnen, instrument en de tempokaart, zonder de toestand van plug-ins (die meldt zich
  soms vanzelf opnieuw). Fader, pan en sends horen er niet bij. Klopt hij niet meer (`frozenOf` null),
  dan klinkt het spoor gewoon live en is de sneeuwvlok gestreept ("Freeze again").
- **Bediening**: rechtsklik in de spoorkop of op het naambordje in de mixer (ook in het losse
  Mix-venster, `which: "track"` in mixLink), commando `freezeTrack`. De inserts staan vast: een klik
  erop opent het menu met Unfreeze (`insertProps`). Teken: `FrozenMark` (sneeuwvlok, `.frz`).
- **Kan niet**: groep, aux, een spoor met een sidechain op een insert (`canFreeze`).
- **Unfreeze** haalt `freeze` weg en zet de take in `removedTakes` (verwijderen zonder verlies: Ctrl+Z
  zet hem terug, opruimen gooit hem weg). Freeze-takes hebben `trackId` `__freeze`: ze staan niet in de
  Clips-lijst en tellen niet als opname van het spoor; opruimen laat een take staan waar een spoor
  naar wijst.

## Bounce in place

Zelfde weg als freeze (`bounceTrack` in offline.ts), maar de uitkomst wordt een nieuw spoor onder het
origineel met dezelfde fader, pan, fase, groep, kleur, sends (nieuwe id's, lijnen mee) en volume- en
panlijnen, zonder inserts. Het hele spoor: tot het eind plus 5 s, het origineel wordt gedempt. Gekozen
regions (regionmenu, commando `bounceInPlace` met een gekozen region, met een tijdselectie alleen het
stuk erin): alleen die klinken, van het begin van de eerste tot het eind van de laatste, zonder staart;
ze gaan van het originele spoor af (hun takes blijven). Eén Ctrl+Z per stap.

## Audio bewerken (zoals AudioSuite)

Regionmenu, kopje PROCESS: Normalize (doel in dBFS, standaard -0.1), Gain (dB), Reverse, Fade in en
Fade out (lengte in ms, vast in het bestand; de region-fade aan die kant gaat naar 0), Strip silence
(drempel in dBFS).

- Werkt op de region, of op alle gekozen regions (Shift/Ctrl-klik) als hij erbij hoort; met een
  tijdselectie alleen op het stuk erin (`editTargets`: knippen op begin en eind, met vaste id's zodat
  knip en uitkomst één undo-stap zijn, `applyEdits`).
- `engine_edit_take`: leest het stuk van de region uit de take (`edit::read`, ook van schijf), past de
  bewerkingen toe (`edit::apply`) en maakt een nieuwe take. De region wijst daarna naar de nieuwe take
  met offset 0; plek, lengte en gain blijven. Omkeren wisselt de fades van de region om.
- Strip silence maakt geen nieuw bestand: `engine_take_sound_parts` (`edit::sound_parts`: vensters van
  10 ms boven de drempel, stiltes korter dan 0,25 s tellen niet, stukken korter dan 0,05 s vallen weg,
  20 ms marge) en `keepParts` (regions.ts) knipt de region op, met korte fades (5 ms) waar geknipt is.

## Opslag

`engine_render_take` en `engine_edit_take` geven vooraan 8 bytes (monsters, kanalen) en dan:

- zonder `dir`: een wav (32-bit float, dus boven 0 dBFS blijft heel) die het scherm in de browseropslag
  zet (`putAudio`); de motor heeft het geluid meteen (`load_sample`);
- met `dir` (projectmap, `ProjectBackend.engineTake`): het pad in `Audio Files`; de motor schreef de wav
  zelf en leest hem van schijf (`load_disk_with_peaks`).

## Testen

- `cargo test -p ohmydaw-engine edit::` (bewerkingen, stilte, tap, en `freeze_klinkt_als_live`: met
  effecten, een synth, een send, een volumelijn en een limiter op de master, verschil onder 1e-6).
- `verify:parity` draait bij elke variant ook `engine/examples/freeze.rs`: elk spoor met inserts of
  instrument bevroren, het hele proefproject live tegen bevroren, onder -100 dB.
- `verify:native` (spec van een bevroren spoor, afdruk, tap-spec) en `verify:theory` (`keepParts`).
- Headless: `.qa-out/site/offline.mjs` (nagebootste app).

Nog niet: freeze met sidechain, bounce met fader en pan erin, een venster met voorbeluisteren zoals
AudioSuite, meer bewerkingen (pitch, time stretch).
