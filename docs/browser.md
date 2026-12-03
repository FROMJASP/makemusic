# De browser

3-12-2026, app 0.69.0. Jasper: "Kan je files browser als apart ding hebben ipv als onderdeel van panel en kan je m
ontwerpen zoals in ableton?" Ontwerpbord `browser-1` (`.qa-out/designs/browser/`).

## Wat het is

Een eigen paneel (`PanelId` `browser`), los van het zijpaneel. Standaard dicht, links (`PANEL_HOME`), te slepen naar
een kant en breder of smaller (`PANEL_WIDTHS.browser`, 240 tot 640). Het staat in Edit en in Mix: in Edit tussen de
andere panelen in `.main`, in Mix in `.main.mixmain` naast het mengpaneel, met alleen de rand van de browser
(`PanelRail only`). Een indeling van voor 0.69.0 kent de browser niet en opent zonder (`cleanLayout` laat onbekende
panelen weg en neemt geen nieuwe op). Het template Ableton zet de browser links.

## Plekken

| Plek | Inhoud | Erin zetten |
|---|---|---|
| Clips | de takes van dit project (`clipRows`, dezelfde als de Clips-lijst) | `placeTakeAt` op het gekozen spoor bij de cursor |
| Instruments | de eigen synth-presets en de drumkit | `setInstrument` / `takeKit` |
| Audio Effects | EQ, Compressor, Reverb, Delay, Limiter, en onder Voice de-esser, gate, ruisonderdrukking, stemketen | `editInserts` |
| Plug-ins | plug-ins van anderen per maker (`groupPlugins`), alleen in de app met plug-ins | `pickPlugin` (instrument of effect, het gekozen formaat) |
| mappen | samplemappen van deze computer | `importFiles` (kopie in het project) |

Zoeken (vanaf twee tekens) kijkt overal tegelijk en toont kopjes per bron. Een letter typen in de lijst of bij de
plekken begint het zoeken.

## Mappen

`src/lib/sampleLibrary.ts` kent drie bronnen met dezelfde vorm naar buiten:

- `disk` (de app vanaf 0.69.0): de app opent zelf een venster (`samples_pick`), onthoudt de map in `sample-roots.json` in
  de datamap van de app en leest alleen binnen gekozen mappen (`Roots::allows`, zoals de projectmappen):
  `samples_roots`, `samples_list`, `samples_read` (ruwe bytes), `samples_forget`. Code: `src-tauri/src/samples.rs`.
- `handle` (Chrome, Edge): File System Access, de handle in IndexedDB (`folders`); na herladen eenmaal "Allow access".
- `list` (andere browsers): een gewoon mapvenster, alleen deze sessie.

## Slepen

Drie soorten: `SAMPLE_DRAG` (pad in de bibliotheek), `TAKE_DRAG` (take-id), `DEVICE_DRAG` (json `BrowserDevice` uit
`src/lib/browserItems.ts`). Het sleepbeeld is een eigen pil (`dragImage`). Neerzetten:

- op een spoor: een lijn op het raster waar het geluid komt (`dropBar`, Alt vrij); een instrument of effect geldt het
  hele spoor;
- op de lege plek onder de sporen: een nieuw spoor met dat geluid of instrument (`dropOnNewTrack`);
- in Mix op een strook (licht op), of naast de stroken voor een nieuw spoor (`MixWindow` `canDrop`/`onDropOn`).

## Toetsen

Pijltjes kiezen (met Auto luister je meteen), rechts opent een map, links sluit hem of gaat naar de ouder en daarna naar
de plekken; bij de plekken kiezen pijltjes een plek en rechts of Enter gaat de lijst in. Enter zet erin, spatie
luistert of stopt, Esc stopt of wist het zoeken. Tonen en verbergen: commando `toggleBrowser`.

## Testen

`.qa-out/site/browser.mjs` (32 controles: oude indeling, View-menu, Clips, toetsenbord, zoeken, slepen naar spoor,
lege plek en strook, Mix, sneltoets, rand, map, plekken, paneel verslepen, herladen). `BASE=http://localhost:4031` voor
een andere server.
