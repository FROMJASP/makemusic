# Command palette

Alle commando's doorzoeken en uitvoeren (stap 6 uit `docs/gaten.md`), zoals de Actions-lijst van REAPER en het zoekveld
van Key Commands in Logic.

## Gebruik

- Openen: commando `commandPalette` (OhMyDAW Mod+Shift+P, REAPER `?` = Shift+/; TEMPLATE_REV 26), View in het
  macOS-menu, of zelf een toets geven in het sneltoetsenvenster.
- Typen zoekt, pijltjes kiezen, Enter of een klik voert uit, Esc of een klik ernaast sluit.
- Zonder zoekvraag staan de laatst gebruikte bovenaan (hooguit 8, per computer in `ohmydaw-palette-recent`), dan de rest
  in de volgorde van `COMMANDS`.
- Elke regel toont naam, groep en de eerste toets uit je eigen set.

## Hoe

- `src/lib/palette.ts` (zonder React): `wordScore` (begin van de naam 100, begin van een woord 80, ergens 50, anders de
  letters in volgorde 20 min 1 per overgeslagen teken), `itemScore` (elk woord moet passen, in de groep telt het half,
  precies de naam +1000), `rankItems`, `remember`.
- `CommandPalette.tsx`, stijl `.cpal*` in studio.css, tekst `src/i18n/palette.ts`.
- De lijst is elk commando waar `cmdRun` in EditWindow iets voor heeft (dus ook in Mix en in een extra venster, waar
  doorgestuurde commando's naar het hoofdvenster gaan). Uitvoeren gaat precies zoals de toets: eerst dicht, dan
  `cmdRun.current[id]`.
- Een nieuw commando staat er vanzelf in zodra het in `COMMANDS`, `s.cmds` en `cmdRun` staat.

## Testen

- `npx tsx scripts/verify-palette.ts` (in `verify:theory`; met de hand uitgeschreven scores en volgordes, de toetsen
  vrij in hun template)
- `.qa-out/site/palette.mjs` (`DEVLOG=1` maakt het devlog-beeld)

## Nog niet

- Eigen scripts en menu-items die geen commando zijn (workspaces, View-schakelaars) staan er niet in.
