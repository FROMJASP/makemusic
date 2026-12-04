# Meer vensters: Edit en Mix los, ook meerdere tegelijk (3-12-2026)

Jasper: "kan je ook mogelijk maken om edit in nieuw scherm te openen. En misschien als iemand
een extra scherm open heeft wil die misschien nog een keer dat scherm openen om elders te tonen.
Is dat mogelijk zonder performance loss/kost?"

Kort antwoord: ja, en het kost per extra venster ongeveer 85 MB en 3% van één kern bij
stilstand (20 sporen), en rond de 200 MB en 6% met 150 sporen. Het hoofdvenster wordt niet
merkbaar trager. Cijfers onderaan.

## Wat je krijgt

- **Window > New Edit window** en **New Mix window** (menubalk van macOS, View-menu in het
  venster, rechtsklik op Edit|Mix), en een knop naast Edit|Mix die een nieuw venster opent van wat
  je nu ziet. Sneltoetsen: commando's `newEditWindow` en `newMixWindow` (standaard zonder toets).
- Zoveel vensters als je wilt, ook twee keer Edit op twee schermen.
- Elk venster heeft zijn eigen zoom, scroll, panelen, weergave (Edit of Mix, staand of liggend),
  linialen, raster, open takes en automationlijnen.
- Het project is één en hetzelfde: bewerken in het ene venster zie je meteen in het andere, en
  undo werkt over de vensters heen (Cmd+Z in welk venster dan ook haalt de laatste wijziging weg,
  ook als die in een ander venster gemaakt is).
- Gedeeld tussen de vensters (zoals in een DAW één playhead en één selectie bestaan): cursor,
  tijdselectie, lus, demp en solo, Click, Count In en de instellingen van opnemen en afspelen.
- Plek en scherm van elk venster worden onthouden (`ohmydaw-window-places`, per label `edit-2`,
  `mix-3`, ...). Een plek op een scherm dat er niet meer is, wordt niet gebruikt.
- Sluiten van het hoofdvenster sluit de rest; een extra venster sluiten laat de rest staan.
- Werkt ook in de browser (dev en mini) met `window.open` en een BroadcastChannel.
- Het oude losse Mix-venster (`/studio/mixer`, "Mix in its own window") blijft bestaan: dat is een
  lichte afstandsbediening die alleen de stroken krijgt.

## Panelen in een eigen venster (4-12-2026)

Jasper: "er moet een scherm zijn die je of ergens naast kan zetten zoals inspector of als aparte
scherm(en), dat zou overigens voor alle schermen moeten werken".

- Rechtsklik op de kop van een paneel (Inspector, Tracks, het zijpaneel met Theory, Key, Song en
  Clips, de Files-browser, en elk paneel dat erbij komt): **Open in its own window**. In dat venster
  rechtsklik op de kop: **Back to the main window** (of gewoon sluiten). Het paneel komt terug op
  zijn plek.
- **Algemene route** (`src/lib/panelWindows.ts`): een paneelvenster is een extra venster met label
  `panel-<id>` (vast, dus één venster per paneel; nog eens openen haalt hem naar voren). Het draait
  het gewone Edit-venster met indeling "alleen dit paneel" (`panelLayout`) en CSS die de rest
  verbergt (`panelCss`, klasse `solo-panel`). Alles wat het paneel doet, gaat dus langs dezelfde weg
  als bij een extra Edit-venster: bewerkingen als patch naar het hoofdvenster.
- Het hoofdvenster laat een los paneel alleen met CSS weg, zolang zijn venster leeft
  (`onWindows` uit `useWindowSync`, `awayPanels`). De indeling zelf verandert niet, dus er gaat
  niets verloren en het paneel komt precies terug waar het stond.
- **Een nieuw paneel** (zoals Notes) hoeft niets te doen: een element met `data-panel="<id>"` in
  `.main`, met als kop een `.ph` (of `.dtab`), en de id in `PANELS` in layout.ts. Het menu op de
  kop en het losse venster komen vanzelf.
- Test: `node .qa-out/site/panelwin.mjs` (Tracks los, een spoor erbij vanuit het paneelvenster,
  terug).

## Lessen uit de testronde in de app (4-12-2026, 0.89.0)

- **Elk venster moet in de capabilities.** Een label dat niet in `src-tauri/capabilities/default.json`
  staat, mag de app niet aanroepen: het paneelvenster bleef leeg en het hoofdvenster hoorde het nooit
  (0.85.0). `scripts/verify-windows.ts` (in `pnpm verify:native`, dus CI) zoekt elke plek die een
  venster maakt en controleert alle labels die daar vandaan komen (ook `panel-<id>` voor elk paneel
  in `PANELS`). Een nieuwe plek die vensters maakt faalt tot hij in die lijst staat.
- **Cursor en playhead na een andere indeling.** Een paneel open of dicht maakt de tijdlijn smaller of
  breder; in stilstand bleven cursor en playhead op hun oude plek, met de koppen rechts dwars door de
  kolom van de spoorkoppen. Nu zet EditWindow ze opnieuw neer en houdt ze in beeld als de zichtbare
  breedte (`viewW`), de kant van de koppen of staand/liggend verandert. Test:
  `.qa-out/site/playheadlayout.mjs` (koppen links en rechts, drie panelen open en dicht).

## Twee routes, en de keuze

**(a) Volgvensters** (zoals het losse Mix-venster): het venster krijgt een samengevatte stand van
het hoofdvenster en stuurt handelingen terug. Licht, maar elk onderdeel van Edit (regions, fades,
drumblokken, piano roll, comps, automation, menu's) zou een eigen "op afstand"-versie nodig hebben.
Het losse Mix-venster liet zien hoeveel dat is: alleen voor de stroken en de insertmenu's al een
eigen protocol. Voor het hele Edit-venster is dat niet te doen zonder dat de twee uit elkaar gaan
lopen.

**(b) Gelijkwaardige vensters**: elk venster heeft het hele project en draait het gewone
Edit-venster; wijzigingen gaan als patches rond (`songPatch.ts`). Alles werkt meteen in elk
venster, omdat het dezelfde code is. Het risico is dat twee vensters tegelijk de motor aansturen,
opslaan of een eigen undo bijhouden.

**Gekozen: (b), met één baas.** Elk venster heeft het hele project en is een volledig
Edit-venster, maar het hoofdvenster (label `main`) blijft de enige die:

- de motor aanstuurt (afspelen, opnemen, meeluisteren, plug-ins laden),
- opslaat (server, browseropslag of projectmap),
- de undo-geschiedenis bijhoudt.

Een extra venster bewerkt dus nooit zijn eigen kopie. `update()` rekent de nieuwe stand uit en
stuurt alleen het verschil (`diff` uit songPatch.ts, zonder `studio`) naar het hoofdvenster
(`edit`). Dat legt het vast met undo en stuurt het verschil van zijn stand aan alle vensters
(`ops`, eens per beeld gebundeld). Zo is er één volgorde van wijzigingen en kunnen vensters niet
uit elkaar lopen. Een patch die niet past (zou niet moeten gebeuren) laat het venster om het hele
project vragen (`want`). De rondgang kost een paar milliseconden, minder dan een beeld.

Undo, redo, afspelen, stoppen, opnemen, exporteren, importeren, freeze en bounce in place gaan als
handeling naar het hoofdvenster (`call`, lijst `FORWARDED` in EditWindow.tsx), net als het openen
van een plug-in-venster (de motor). Onze eigen effectvensters opent het extra venster zelf.

## Code

| Bestand | Wat |
|---|---|
| `src/lib/winLink.ts` | berichten (`WinMsg`), het kanaal, een venster openen, plek onthouden |
| `src/components/studio/windowSync.ts` | `useWindowSync` (hoofd- en extra venster), `FollowerConn`, `applyShallow` |
| `src/components/studio/RemoteEdit.tsx` | pagina `/studio/window?song=&win=`: wacht op het project, dan `EditWindow` met `follower` |
| `src-tauri/src/peakreaders.rs` | pieken per venster (zie meters) |
| `src/lib/mixLink.ts` | `openLink`: hetzelfde kanaal als het losse Mix-venster (Tauri-events of BroadcastChannel) |

- **Berichten.** Een extra venster zegt `hello` en krijgt `full` (song, takes, titel, gedeelde stand,
  transport, en bij een projectmap het pad). Daarna `ops`, `takes`, `title`, `shared`, `tx` en (in
  de browser) `pos`. Het venster pingt elke seconde; drie seconden niets is dicht. Het hoofdvenster
  stuurt elke seconde zijn transport als hartslag; tien seconden niets en het extra venster sluit.
- **`applyShallow`**: past de patch toe zonder het hele project te kopiëren, alleen wat op het pad
  ligt. React tekent dan alleen wat veranderde, en de volgende `diff` slaat de rest over.
- **Panelen per venster**: `keepLayoutHere()` in `layout.ts`; de indeling van de computer
  (`ohmydaw-layout`) blijft zoals hij is, een extra venster begint ermee en houdt zijn wijzigingen
  voor zich.
- **Opslag in een extra venster**: `readOnly(...)` in RemoteEdit. Opslaan doet niets; bij een
  projectmap mogen geen takes geschreven worden (één projectbestand, dat schrijft het hoofdvenster).
- **Menubalk van macOS**: de menu's zijn van het hoofdvenster, maar staat een extra venster vooraan,
  dan krijgt dat venster het item (`focusedExtra` in AppMenu.tsx, bericht `menu`). Zoomen en de
  weergave gelden dan dat venster.

## Playhead en meters: elk venster leest zelf

Het hoofdvenster stuurt geen playhead of meters door in de app. Elk venster vraagt elk beeld zelf
de binaire status van de motor (`engine_status_bin`, stap 9 van `docs/zware-sessies.md`) en rekent
de playhead uit de positie, de samplerate en de vertraging van de uitgang, met de tempokaart van
zijn eigen kopie van het project. Het hoofdvenster stuurt alleen bij start en stop wat het
transport doet (`tx`: samplerate, begin van de lus, volgorde van de sporen in de motor).

De motor zet zijn pieken bij elke statusvraag op nul. Een tweede lezer zou dus de pieken van de
eerste wegnemen. `PeakReaders` in de app-schil houdt per venster (label) de hoogste waarden bij
sinds dat venster de vorige keer vroeg; met één venster doet hij niets. Getest in
`peakreaders::tests`.

Een extra venster leest de motor alleen tijdens afspelen of als er een spoor scherp staat of
meeluistert; stil doet het niets.

In de browser (dev, mini) is er geen motor: het hoofdvenster rekent het geluid en stuurt 30 keer
per seconde de playhead en de meters (`pos`).

## Kosten, gemeten op de Mini (3-12-2026)

Opstelling: een eigen programma met WKWebView (`winbench`, dezelfde WebView als de app via wry),
productiebuild van de studio (`pnpm build:studio`, `scripts/serve-studio.mjs`), elk venster 640
breed naast elkaar, een project met 20 of 151 sporen (zonder audio), drie vensters (hoofd + 2).
Geheugen is de phys_footprint van het WebContent-proces van elk venster, CPU is procent van één
kern over 10 s. Afspelen is hier de browserweg (het hoofdvenster rekent en stuurt playhead en meters
door), dus voor het hoofdvenster eerder te zwaar dan in de app. Het scherm van de Mini was
vergrendeld; de occlusie van WebKit stond uit zodat alle vensters echt tekenden.

| | hoofdvenster | per extra venster | GPU-proces (gedeeld) |
|---|---|---|---|
| 20 sporen, stil, alleen hoofd | 8,6% / 129 MB | | 0,5% |
| 20 sporen, stil, + 2 vensters | 8,4% / 133 MB | **2,8% / 85 MB** | 0,8% |
| 20 sporen, afspelen, alleen hoofd | 15,2% / 156 MB | | 10,5% |
| 20 sporen, afspelen, + 2 vensters | 17,0% / 160 MB | **8,3% / 108 MB** | 21,3% |
| 150 sporen, stil, alleen hoofd | 37,9% / 750 MB | | 1,1% |
| 150 sporen, stil, + 2 vensters | 41,5% / 668 MB | **5,9% / 210 MB** | 0,9% |
| 150 sporen, afspelen, alleen hoofd | 65,5% / 677 MB | | 14,9% |
| 150 sporen, afspelen, + 2 vensters | 83,7% / 744 MB | **25% / 238 MB** | 32,1% |

Wat dat betekent:

- **Geheugen**: een extra venster is een eigen WebContent-proces met een eigen kopie van het
  project en de schermcode: ~85 MB bij 20 sporen, ~210 MB bij 150. Het geluid zelf zit in de motor
  en telt niet dubbel.
- **Stil**: een extra venster kost bijna niets (3 tot 6%), het hoofdvenster blijft gelijk.
- **Afspelen**: elk venster tekent zijn eigen playhead en meters, dus het tekenen schaalt met het
  aantal vensters (ook het gedeelde GPU-proces). In de browser betaalt het hoofdvenster daarbij het
  doorsturen van de meters (+9% per venster bij 150 sporen); in de app leest elk venster zelf en
  valt dat weg, alleen de pieken per venster in Rust komen erbij (een paar optellingen per spoor).
- **De motor** merkt niets: het geluid wordt één keer gerekend, wat er ook open staat.
- Tijdens het openen rekent een extra venster een paar seconden (eerste tekening van alle sporen).

Gevonden tijdens het meten: het hoofdvenster zelf kost stil al 38% van een kern met 150 sporen
(8,6% met 20). Dat staat los van de vensters en is een eigen klus.

Opnieuw meten (alleen macOS): `swiftc -O scripts/winbench.swift -o /tmp/winbench`, `pnpm build:studio`,
`node scripts/serve-studio.mjs`, dan `/tmp/winbench http://localhost:4097 150 2`.

## Testen

- `node .qa-out/site/windows.mjs`: twee pagina's; spoor erbij in het extra venster verschijnt in
  beide, undo in het hoofdvenster en in het extra venster, redo, eigen zoom, gedeelde demp,
  afspelen vanuit het extra venster (playhead en meters lopen mee), een tweede venster in Mix,
  sluiten van een extra venster laat de rest, sluiten van het hoofdvenster sluit alles.
- `node .qa-out/site/remotefx.mjs`: het oude losse Mix-venster werkt nog.
- `cargo test -p ohmydaw-desktop peakreaders`.

## Nog niet

- Bestanden slepen naar een extra venster en de PROCESS-bewerkingen (normaliseren, enz.) bij een
  projectmap: die schrijven in de map, en dat doet alleen het hoofdvenster. Doe ze daar.
- Een venster koppelen aan een ander scherm met één klik (nu: slepen, de plek wordt onthouden).
