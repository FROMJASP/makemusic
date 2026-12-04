# Markers

Stap 2 van de lijst uit `docs/gaten.md` (4-12-2026, app 0.183.0). Plekken met een naam, kleur en nummer, los van de
delen (de secties met akkoorden, die op de Arranger-liniaal staan). Zoals Memory Locations in Pro Tools, de markers van
Logic en Cubase en de markers van REAPER.

## Data (`src/lib/markers.ts`)

- `SongData.markers`: `{ id, num, at, name, color? }`. `at` in maten, mag een deel van een maat zijn. `num` is vast:
  "ga naar marker 3" springt naar de marker met nummer 3, niet naar de derde van links. Een nieuwe krijgt het kleinste
  vrije nummer (`freeNumber`), de naam "Marker n".
- `renumber` ruilt: krijgt een marker het nummer van een ander, dan krijgt die het oude nummer. `numberByPosition`
  nummert opnieuw van links naar rechts.
- Kleur: eigen (`MARKER_PALETTE`), anders die van het nummer (`markerColor`).
- `cleanMarkers`: dubbele id's weg, dubbele nummers een vrij nummer, plek niet voor 0.

## Mee met de tijd

- Tijd invoegen en weghalen (`timeEdit.ts`) en Shuffle op alle sporen schuiven markers mee; een marker op maat 0 blijft
  staan, een marker in weggehaalde tijd komt op het begin ervan (zoals notities met een plek).
- De arranger (`arranger.ts`): een deel verplaatsen neemt zijn markers mee (zelfde id en nummer), een kopie kopieert ze
  met een nieuw id en het eerste vrije nummer.

## Scherm

- Liniaal Markers (rechtsklik op een liniaal): vlaggetjes met nummer en naam (`MarkerRuler.tsx`, `markers.css`), een
  lijn erachter tot onderin. Klik gaat erheen (tijdens afspelen speelt hij daar verder), slepen verplaatst op het raster
  (vrije toets los, Esc breekt af), dubbelklik hernoemt, rechtsklik: Go to, Rename, Number, kleur, Number by position,
  Delete. Dubbelklik op een lege plek zet er een; rechtsklik op een lege plek "Add marker here".
- Lijst (`MarkerList.tsx`): nummer, naam, maat|tel|tick en tijd; klik gaat erheen, dubbelklik hernoemt, + zet er een op de
  cursor.
- Telefoon (Remote): de echte markers; zonder markers de delen, zoals vroeger.

## Sneltoetsen (TEMPLATE_REV 25)

| Set | Toevoegen | Naar 1 tot 9 | Volgende / vorige | Lijst |
|---|---|---|---|---|
| OhMyDAW | M | Alt+1 tot 9 | Alt+. / Alt+, | Mod+Alt+K |
| Pro Tools | Enter (numeriek) | Alt+1 tot 9 | | Mod+5 (numeriek) |
| Logic | Alt+' | Alt+1 tot 9 | Alt+. / Alt+, | Mod+Alt+K |
| Ableton | Mod+Alt+M | Alt+1 tot 9 | Alt+. / Alt+, | Mod+Alt+K |
| Cubase | Insert | Num1 tot Num9 | Shift+N / Shift+B | Mod+M |
| REAPER | M | 1 tot 9 | ] / [ | Mod+Alt+Shift+R |

Ook in het macOS-menu (Edit en Window).

## DAWproject

Markers gaan als `Marker` met `time`, `name`, `color` en `comment="marker n"` naast de delen (die hebben
`comment="n bars"`). Terug: wat "n bars" heeft wordt een deel, al het andere een marker (met het nummer als het erin
staat). Een bestand uit een ander programma krijgt dus markers en één deel tot vier maten na de laatste marker;
vroeger werden die markers delen.

## Testen

- `scripts/verify-markers.ts` (in `verify:theory`): met de hand uitgeschreven nummers, volgende/vorige, ruilen,
  opschonen, tijd invoegen en weghalen, Shuffle, arranger verplaatsen en kopiëren.
- `scripts/verify-dawproject.ts`: rondgang met nummer, plek, naam en kleur; het handgemaakte bestand geeft markers.
- `.qa-out/site/markers.mjs` (`DEVLOG=1` maakt `public/devlog/markers.jpg`).
