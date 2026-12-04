# Scripts

Stand: 4-12-2026. Coördinator (namens Jasper): "Een plan voor een script-API zoals ReaScript: taal, sandbox, wat scripts
kunnen en welke rechten ze krijgen. Bouw daarna een eerste versie met acties op het project, met undo en uit te voeren
vanuit het sneltoetsenvenster."

## Hoe anderen het doen

| | Taal | Wat het kan | Grens |
|---|---|---|---|
| **REAPER (ReaScript)** | Lua, EEL2, Python | bijna alles wat de app kan: sporen, items, takes, envelopes, acties, eigen vensters (gfx) | geen: een script draait in het proces, met de rechten van de gebruiker |
| **Bitwig** | Java/JavaScript (controller-API) | vooral bediening (controllers), beperkt op het project | per extensie |
| **Logic (Scripter)** | JavaScript | alleen MIDI-events op één spoor, in realtime | sandbox: geen bestanden, geen netwerk |
| **Ableton** | Max for Live (JS in Max), Python voor remote scripts | Live Object Model | M4L draait in Max |

## Keuzes

- **Taal: JavaScript.** Het scherm is al JavaScript, de motor-API spreekt JSON, en wie een DAW scriptet kent het meestal
  (Logic Scripter, Max). Geen tweede taal in de app (geen Lua-interpreter, geen Python).
- **Sandbox: een Web Worker zonder netwerk.** Een script draait niet in het venster maar in een eigen worker (blob, eigen
  thread), dus het kan de pagina, de DOM, cookies en het token niet aanraken en het scherm niet laten hangen. In de worker
  worden vóór het script `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`, `Worker`, `indexedDB`,
  `caches`, `BroadcastChannel` en `navigator` weggehaald (ook van de prototypes). Code met `import(` wordt geweigerd.
  Na 5 seconden wordt de worker gestopt (een eindeloze lus kost niets). Het script krijgt een **kopie** van het project.
- **Uitkomst: één undo-stap.** Wat het script met de kopie deed wordt gecontroleerd (`checkResult`: een object, sporen met
  een unieke id, delen met maten, een tempo, hoogstens 50 MB) en dan in één `update(..., "Script: <naam>")` op het project
  gezet. Ctrl+Z draait het hele script terug. Mislukt het, dan verandert er niets en meldt de studio de fout.
- **Rechten in stappen.** Versie 1 kent één recht: het project lezen en veranderen (wat een gebruiker ook met de hand kan).
  Later, per script gevraagd met een eigen dialoog en per computer onthouden: `transport` (afspelen, cursor), `engine`
  (renderen, analyseren), `files` (alleen een map die de gebruiker kiest), `net` (alleen genoemde adressen). Een script
  zonder die rechten krijgt de functies niet in zijn API, dus er valt niets te omzeilen.

## Wat een script krijgt (versie 1, gebouwd in app 0.150.0, Scripts)

```js
// project: een kopie van SongData (src/lib/song.ts): tracks, regions, midiClips, drumClips, sections, bpm, ...
// ohmydaw: hulpjes
ohmydaw.tracks()            // alle sporen (de objecten zelf, dus t.name = "x" werkt)
ohmydaw.track("Vocal")      // een spoor op naam of id
ohmydaw.addTrack("Pad")     // nieuw spoor achteraan, geeft het spoor
ohmydaw.removeTrack(id)     // uit de lijst (zoals verwijderen in de studio: regions blijven in de data)
ohmydaw.regions(trackId)    // de regions van een spoor (lijst, aan te passen)
ohmydaw.midiClips(trackId)  // de MIDI-blokken van een spoor
ohmydaw.selection           // { tracks: [ids], from, to, cursor } in maten, alleen lezen
ohmydaw.uid()               // een nieuwe id
log("...")                  // een regel in de melding na afloop
```

## Waar

- **Scripts staan per computer** (`ohmydaw-scripts` in localStorage): naam, code en een toets. Ingebouwd: een paar
  voorbeelden (sporen nummeren, kleuren op naam, korte regions dempen, MIDI een octaaf omhoog), te kopiëren en aan te passen.
- **Sneltoetsenvenster** (Mod+/), sectie Scripts: per script ▶ (uitvoeren), een toets (klik en druk; een toets die al bij
  een commando hoort wordt geweigerd met de naam erbij), bewerken (code in een tekstvak, Save, Run, Delete) en + New script.
- Een toets van een script werkt in het Edit-venster (`ScriptHost` in EditWindow luistert, zoals de commando's niet in een
  tekstveld). Uitvoeren loopt via `setScriptHost` (scripting.ts): zonder open project is ▶ grijs.

## Testen

`scripts/verify-scripting.ts` (in `verify:theory`): de voorbeelden op een proefproject, de controle van de uitkomst en de
weigeringen, met dezelfde API-code als de worker (`API_SRC`). `.qa-out/site/scripting.mjs`: een script maken in het
sneltoetsenvenster, een toets geven, uitvoeren met de toets, undo, en een script dat `fetch` probeert of blijft hangen.

## Versie 2: rechten (gebouwd in app 0.154.0, Scripts v2)

Een script vraagt rechten op een eigen regel: `// @allow transport, selection`. De eerste keer vraagt de studio het de
gebruiker met een eigen dialoog ("Allow script?", Allow / Don't allow); het antwoord blijft bij het script
(`UserScript.granted`, per computer) en is in het sneltoetsenvenster in te trekken (de knopjes bij "Allowed:"). Zonder
recht staat de functie niet in de API, dus er valt niets te omzeilen; een onbekend recht weigert het script.

- `transport`: `ohmydaw.transport` (`playing`, `position` in maten, `seconds`, `bpm`, `loop`) en `play()`, `stop()`,
  `locate(maat)`, `setLoop(van, tot)` (`setLoop(null)` zet hem uit).
- `selection`: `ohmydaw.selection.regions` en `.clips` (per spoor de id's van de gekozen stukken) en
  `select({ tracks, from, to, regions })`.

Lezen is een momentopname van het begin van het script. Handelingen gebeuren na afloop, in volgorde, na het
bijwerken van het project (één undo-stap voor wat het script aan het project deed; afspelen en selecteren zitten niet
in undo). `cleanActions` laat alleen bekende handelingen met geldige getallen door, en alleen met het recht ervoor.
Voorbeeld "Loop the selected region". Testen: `verify-scripting.ts`, `.qa-out/site/scripting.mjs`.

## Nog niet

Rechten `engine`, `files` en `net`, eigen vensters of knoppen uit een script, scripts die op een gebeurtenis draaien (bij opnemen,
bij openen), een script als effect op MIDI (zoals Logic Scripter), scripts delen via het account.
