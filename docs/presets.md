# Presets voor effecten

Effectenlijst stap 6 (app 0.181.0). Een instelling van een eigen effect bewaren en terugzetten, ingebouwd en eigen.

## Wat een preset is

- Alleen de waarden van de schuiven (`Effect.params`) van één effectsoort. Wat ontbreekt is de standaard van het effect
  (`fullParams`), dus een ingebouwde preset noemt alleen wat ertoe doet.
- Niet: de toestand van een plug-in van anderen (die hebben hun eigen presets), het geleerde ruisprofiel, sidechain, A/B.
- `KEEP`: parameters die nooit in een preset zitten en bij terugzetten blijven staan. Nu alleen de toonsoort van Tune
  (`key`, `scale`): die hoort bij het stuk.
- Herkennen is afgeleid, geen toestand: de knop toont de eerste preset (eigen eerst) waarvan alle parameters gelijk zijn
  (`matchPreset`). Een schuif verzetten maakt de knop weer "Presets".

## Waar

- `src/lib/presetClean.ts`: regels zonder React (ook de server): `cleanParams` (alleen bekende sleutels, eindig, binnen
  bereik), `fullParams`, `sameParams`, `matchPreset`, `applyPreset`, `cleanPresetSync`, `mergePresets` (zoals templates:
  bij hetzelfde id wint de nieuwste, weggooien telt overal), hoogstens 500.
- `src/lib/presets.ts`: de ingebouwde set (`BUILT_IN_PRESETS`, drie of vier per effect), eigen presets op deze computer
  (`ohmydaw-presets`, `ohmydaw-presets-deleted`) en met een account in `users.prefs.presets` via `/api/prefs`
  (`pullPresets` een keer per pagina als een effectvenster opent; elke wijziging gaat er na 800 ms heen).
- `FxWindow.tsx`: `PresetButton` in de kop (naast A|B): ingebouwd, eigen, Save preset…, en bij een eigen preset die
  klopt Rename en Delete (rode bevestiging). Teksten `src/i18n/presets.ts`, stijl `.fxpre` in studio.css.
- Geen databasemigratie: `users.prefs` is jsonb.

## Testen

- `verify:theory` draait `scripts/verify-presets.ts` (met de hand: standaard plus preset, begrenzen, Tune houdt zijn
  toonsoort, herkennen, EQ Telephone band voor band, elke ingebouwde waarde bekend en binnen bereik, geen twee gelijke,
  schoonmaken en samenvoegen).
- `.qa-out/site/presets.mjs` (zetten, herkennen, verzetten, bewaren, hernoemen, weggooien; `DEVLOG=1` maakt
  `public/devlog/presets.jpg`).
