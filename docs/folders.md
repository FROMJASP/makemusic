# Track folders

Sporen in een map zetten om ze in te klappen, samen te verbergen, te dempen en solo te zetten, zonder dat het een bus is
(stap 6 uit `docs/gaten.md`), zoals folder tracks in Cubase en Logic. Een groep blijft een bus (`docs/sends.md`).

## Gebruik

- Een map maken: commando `folderTracks` (OhMyDAW Mod+Shift+G; TEMPLATE_REV 27, Track in het macOS-menu) zet de gekozen
  sporen in een nieuwe map; ook "Folder track" in + New track en "New folder with this track" in het menu van een spoorkop.
- Erin en eruit: slepen in de sporenlijst of de tijdlijn (zoals bij een groep), of het kopje GROUP in het spoormenu (de
  mappen staan daar met "Folder" erachter).
- De kop van een map: mapje voor de naam, S, M en inklappen. Geen fader, pan, inserts, fase of automation.
- M op de map dempt alle leden, S zet ze solo (een gedempt lid blijft stil, zoals bij een groep). Verbergen en vastzetten
  werken voor de map met zijn leden.
- Remove folder: de leden blijven. Delete folder and its tracks gooit alles weg (Undo zet het terug).
- In de mixer staat geen strook voor de map; de leden staan er gewoon.

## Hoe

- `TrackSpec.kind` "folder"; de leden wijzen ernaar met `group`, net als leden van een groep. Daardoor werken de lijst,
  slepen, inklappen en verbergen vanzelf (`isBox` in `src/lib/folders.ts`, gebruikt in `trackOrder.ts` en EditWindow).
- Alles wat over geluid gaat kijkt naar `kind === "group"`: mixer, motor (`groupOf` in nativeSpec), export, sends. Een
  lid van een map speelt dus in de master. De map zelf is een stil spoor zonder regions (`playedAs` "regions").
- Demp en solo: `audibleOf` (sends.ts) dempt de leden van een gedempte map (`withFolders`) en behandelt solo op een map
  als solo op een groep. Meeluisteren via de motor volgt dezelfde regels.
- Geen send of sidechain naar of van een map (`sendTargetsOf`, `canKey`).
- DAWproject: de map gaat niet mee, de leden los.

## Testen

- `npx tsx scripts/verify-folders.ts` (in `verify:theory`; met de hand uitgeschreven: demp en solo, volgorde, slepen,
  sends, wat de motor krijgt)
- `.qa-out/site/folders.mjs` (nagebootste motor; `DEVLOG=1` maakt het devlog-beeld)

## Nog niet

- Een map in een map, of een groep in een map.
- Mappen in DAWproject als eigen map.
