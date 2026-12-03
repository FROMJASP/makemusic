# Undo History, sporen vastzetten en samen hernoemen

Drie functies uit de vergelijking met de nieuwste DAW's (3-12-2026, app 0.73.0).

## Undo History

Zoals het venster Undo History van Pro Tools en Logic: alle stappen onder elkaar, de
huidige gemarkeerd, wat je ongedaan maakte gedimd en schuin. Klik op een stap en je gaat
daarheen, vooruit of terug, in één keer. Bovenaan staat "Opened": de stand bij openen.

- Openen: Edit > Undo History (macOS-menu en het Edit-menu in het venster), sneltoets
  Mod+Alt+Z (Logic-set: Alt+Z, zoals in Logic), commando `undoHistory`. Esc sluit.
- Code: `src/lib/undoHistory.ts` (geen React). `remember(h, stand, label)` bewaart de stand
  van vóór een wijziging; binnen 600 ms zonder andere naam is het één stap (een fader slepen).
  `step` is undo/redo, `jump(h, nu, i)` gaat naar na stap `i`, `historyRows` geeft de rijen.
- Namen: `update(fn, label?)` in `EditWindow.tsx` (ook `updateTrack`, `editRegions`,
  `editAnyClips`). Zonder label leidt `describeChange` een naam af uit het verschil
  (`songPatch.diff`): "Fader Guitar", "Move region", "Add track", "Rename clips", "Tempo".
  Een label krijgen nu: dupliceren, groeperen, knippen, crossfade, wissen van een selectie,
  verplaatsen van meer stukken, opnemen, importeren, een clip neerleggen, freeze, bounce in
  place, samen hernoemen. Een nieuwe handeling waar de afgeleide naam niet zegt wat het is:
  geef `update` een label (Engels, kort).
- Afleiden loopt het hele project door; daarom alleen als het venster open is, en per paar
  standen onthouden (`WeakMap`).
- Herladen begint een nieuwe geschiedenis (zoals elke DAW). Een extra Edit- of Mix-venster
  heeft geen eigen lijst; zijn undo gaat naar het hoofdvenster.
- Venster: `UndoHistory.tsx`, stijl in `edits.css`, te slepen (`useDragWindow("undoHistory")`).

## Sporen vastzetten (Track Pin)

Zoals Track Pin in Pro Tools 2026.4: een vastgezet spoor staat bovenaan het Edit-venster en
blijft daar bij verticaal scrollen. Staand bewerken en de mixer: links, bij horizontaal
scrollen. Meer tegelijk mag; een vastgezette groep neemt zijn leden mee, een vastgezet lid
staat los vooraan.

- Aan en uit: rechtsklik op de spoorkop, een rij in de Tracks-lijst, het naambordje in de
  mixer of de naam in staand bewerken ("Pin to top"); commando `pinTrack`. Het speldje bij de
  naam zet hem los.
- Bewaard in de studiostand van het project (`StudioState.pinned`), dus geen undo-stap,
  net als verbergen van linialen.
- Code: `src/lib/trackPin.ts` (`pinFirst`, `togglePins`). De rijen gaan vooraan
  (`editRows`, `mixOrder`), CSS `position: sticky` met `--pin-at` (de opgetelde maat van de
  vastgezette ervoor) en `--rulers-h`; `usePinOffsets` meet die na elke render.

## Samen hernoemen

Kies meer sporen (Shift- of Cmd/Ctrl-klik) of meer clips in de Clips-lijst en kies
"Rename n tracks…" / "Rename n clips…" (rechtsklik, F2 in Clips, commando `renameTracks`).

- Number: één naam met een oplopend nummer ("Vox 1", "Vox 2"), begin naar keuze. Het voorstel
  is het gemeenschappelijke begin van de namen.
- Replace: zoeken en vervangen (gewone tekst, geen regex), Match case.
- Het voorbeeld eronder toont oud en nieuw; Enter hernoemt, Esc niet. Eén undo-stap.
- Clips gaan in opnamevolgorde (oudste eerst) en schrijven naar `clipNames`.
- Code: `src/lib/batchRename.ts` (`renameAll`, `commonBase`), venster `RenameMany.tsx`.

## Testen

- `pnpm verify:theory` draait `scripts/verify-edits.ts` (namen afleiden, springen,
  samenvoegen, vastzetten, hernoemen).
- `.qa-out/site/edits.mjs [basis]`: vastzetten in Edit, Tracks-lijst, Mix en staand, herladen,
  hernoemen in Edit, Mix en Clips, Undo History heen en terug. Tegen de dev-server herladen
  andere sessies soms de pagina; dan tegen de statische studio (`build:studio` met
  `STUDIO_OUT`, `serve-studio.mjs`).
