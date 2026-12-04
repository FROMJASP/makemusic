# Strook-presets

Stap 3 van de lijst uit `docs/gaten.md` (4-12-2026, app 0.184.0). Een hele kanaalstrook bewaren en terugzetten, zoals
Channel Strip Settings in Logic en Track Presets in Cubase.

## Wat erin zit (`src/lib/stripPreset.ts`)

- Inserts (met parameters, A/B en de toestand van een plug-in van anderen), sends, fader, pan en fase.
- Niet: geluid, regions, blokken, het instrument, automation, naam, kleur, ingang.
- Sends en sidechains wijzen naar een spoor. We bewaren ook zijn naam (`toName`, `sidechainName`). Terugzetten zoekt het
  spoor op id, dan op naam (nooit het spoor zelf); niet gevonden: de send of sidechain valt weg.
- Terugzetten vervangt de hele strook; effecten en sends krijgen nieuwe id's. Lijnen van de oude inserts en sends gaan weg,
  volume- en panlijnen blijven.

## Opslag

Op dezelfde opslag als de effectpresets (`docs/presets.md`): per computer in `ohmydaw-strip-presets`, met een account in
`users.prefs.presets.strips` via `/api/prefs`. `mergePresets` voegt ze samen met dezelfde lijst weggegooide id's
(`ohmydaw-presets-deleted`). Hoogstens 100, elk tot 2 MB (een plug-in kan veel toestand hebben); te groot geeft een melding.

## Scherm

Rechtsklik op de naam in een spoorkop of op het naambordje van een strook in de Mix (ook het losse Mix-venster):
blok STRIP PRESET met "Save strip as preset…", de presets (zetten op dit spoor, of op alle gekozen sporen) en
"Delete a strip preset…" (tweede menu, dan een rode bevestiging).

## Testen

- `scripts/verify-strippresets.ts` (in `verify:theory`): met de hand uitgeschreven strook, terugzetten in hetzelfde en een
  ander project (sends op naam, sidechain weg), lijnen, opschonen, samenvoegen.
- `.qa-out/site/strippresets.mjs` (`DEVLOG=1` maakt `public/devlog/strippresets.jpg`).
