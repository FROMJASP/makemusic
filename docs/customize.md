# Eén Customize-venster

5-12-2026, app 0.224.0. Jasper: "We hebben nu verschillende soorten customise schermen maar ik stel voor dat we dit in 1
scherm maken." "Workspace" is het geheel van al je aanpassingen; zo heet het overkoepelend.

## Wat het is

Een zwevend venster (`CustomizeWindow.tsx`, stijl `customize.css`, teksten `src/i18n/customize.ts`), niet modaal en te
verslepen (`useDragWindow("customize")`), zodat je de studio ernaast ziet veranderen. Esc sluit (`useEscClose`). StudioMenus
tekent het, dus het werkt in Edit, Mix, Projects en elk los venster. Links de onderdelen, rechts hun instellingen:

| Onderdeel | Inhoud | Was |
|---|---|---|
| Workspace | workspaces kiezen, bewaren, weggooien (rode vraag), delen en gedeelde bekijken (`openSharedWorkspaces`) | View > Workspace (alleen nog snel wisselen; bewaren en delen staan sinds 0.227.0 alleen hier, in het macOS-menu blijven `ws:*`) |
| Layout | template, spoorkoppen links/rechts, accentkleur, onderdelen van de kop, export/import, panelen links/rechts/verborgen, "Drag panels…" | View > Customize layout (de sleepstand bestaat nog, via de knop) |
| Toolbar | de balk op ware grootte (`ToolbarCustomizerBody`) | Customize toolbar, een los venster |
| Track headers | het spoor op vier hoogtes (`HeaderCustomizerBody`) | Customize track headers, een los venster |
| Mouse | `MouseMappings` | onderaan het sneltoetsenvenster |
| Keys | `HotkeysPanel noMouse` (sets, alle commando's, MIDI, scripts) | het sneltoetsenvenster |
| Theme | `ThemeSection.tsx`: een plek voor de sessie themes-look | nieuw |
| Preferences | uitlegvak aan/uit, updates, cursor, broncode (AGPL) | Setup > Preferences |

## Openen

`openCustomize(onderdeel?, toggle?)` (`src/lib/customize.ts`, event `studio:customize`). Zonder onderdeel: waar je het
laatst was (`ohmydaw-customize`). Commando's: `customizeLayout` heet nu "Customize" (zelfde id, dus bestaande toetsen
blijven; nog eens drukken sluit), `preferences` opent Preferences, `hotkeys` opent Keys. Rechtsklik > "Customize…" opent op
het juiste onderdeel: lege plek in de balk (Toolbar), spoorkop (Track headers). View-menu en het macOS-menu hebben één
regel "Customize…". `studio:open` met `hotkeys` of `prefs` (oude aanroepen) gaat ook naar dit venster.

Wat alleen het Edit-venster kan (een workspace op het project zetten, de sleepstand van de panelen) meldt EditWindow via
`setCustomizeHost`; op Projects geldt alleen de indeling.

## Testen

`tests/e2e/customize.mjs` (in `pnpm test:e2e`).

## Edit-menu in de kopbalk

Sinds 0.227.0 (`EditMenu.tsx`): Undo, Redo en Undo History, in Edit en Mix gelijk, roept `cmdRun` aan.
