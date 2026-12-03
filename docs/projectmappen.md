# Projecten als map op schijf

Plan van 1-12-2026. Aanleiding: een project van Jaspers Windows-pc openen op zijn
MacBook gaf 89 "missing audio files". Het geluid stond in de browseropslag van de
app op Windows en was nergens als bestand te vinden. Jasper: "in andere daws werkt
het toch ook veel simpeler niet?"

## Doel

Een project is een gewone map, zoals in Pro Tools, Logic en REAPER. Wil je het op
een andere computer, dan zet je die map in Dropbox, iCloud, OneDrive of op een
externe schijf. Geen account nodig, geen server, en je opnames zijn gewone
wav-bestanden die ook een andere DAW kan openen.

Wat daarmee verdwijnt:

- missende audio tussen computers (het geluid reist met de map mee);
- opslag, schaal en backups van projecten op onze server;
- de browseropslag (IndexedDB) als enige plek van je opnames, die de browser
  bij een volle schijf mag opruimen.

## Hoe het eruitziet voor de muzikant

- **Projects** toont "New project", "Open..." en de recente projecten van deze
  computer. Een recent project waarvan de map weg is, staat er grijs bij met
  "Locate".
- **Nieuw project**: naam, samplerate en waar (standaard de OhMyDAW-map, zie open
  vragen). De app maakt de map meteen aan.
- **Opslaan gaat vanzelf**, zoals nu: elke wijziging staat binnen een seconde op
  schijf. Er komen "Save as..." (een kopie onder een andere naam of plek) en
  "Show in Finder/Explorer".
- **Opnemen** schrijft de take direct als wav in de map van het project.
- **Importeren** kopieert het bestand in de map, zoals nu in de browseropslag.
- **Exporteren** zet de mix standaard in de submap `Bounces`.

## De map

```
My Song/
  My Song.ohmydaw          het project (json): SongData, de takes, versie van het formaat
  Audio Files/
    Guitar - Take 1 - 3f9a2c1e.wav
    Vocals - Take 4 - lap 2 - 8b01d77a.wav
  Bounces/
    My Song 2026-12-01.wav
  Session File Backups/
    My Song 2026-12-01 1530.ohmydaw   de laatste 20 versies, zoals Pro Tools
```

- Het projectbestand bevat alles wat nu in `songs.data` staat, plus de lijst takes
  (wat nu de tabel `takes` op de server en het vak `takemeta` in IndexedDB is).
  Een take verwijst naar zijn bestand met een pad **binnen de map**, nooit absoluut,
  zodat de map overal kan staan.
- Bestandsnamen zijn leesbaar (spoor, take, lap) met een stukje van het id erachter,
  zodat ze nooit botsen en hernoemen van een spoor niets breekt.
- `"format": 1` in het bestand; een nieuwere app leest oudere versies.

## Techniek

### In de app (Rust, `src-tauri`)

Nieuwe commando's, met tests:

| Commando | Wat |
|---|---|
| `project_create(dir, name)` | map, submappen en een leeg projectbestand |
| `project_read(path)` | projectbestand lezen |
| `project_write(path, json)` | atomisch schrijven (tijdelijk bestand, dan hernoemen) en af en toe een versie in `Session File Backups` |
| `project_audio_write(project, name, bytes)` | wav in `Audio Files` (voor import en opnames van de oude weg) |
| `project_audio_read(project, rel)` | bytes van een bestand, voor afspelen en golfvormen |
| `project_exists(paths)` | welke recente projecten er nog zijn |
| `project_lock` / `project_unlock` | slotbestand met computernaam, zie hieronder |

- **Opnemen**: de motor schrijft nu naar `app_data/takes` en knipt daarna takes met
  `engine_take_from_recording`. Die knip-stap schrijft voortaan in `Audio Files`
  van het open project, en geeft het scherm alleen het pad, niet de hele wav.
- **Afspelen**: de motor kan een wav dan zelf van schijf laden (`engine_load_file`),
  in plaats van dat het scherm hem uitpakt en als bytes doorgeeft. Dat is sneller
  bij lange opnames. Andere formaten (mp3, flac) zet het importeren eerst om naar wav.
- **Vensters**: `tauri-plugin-dialog` voor "Open...", "Save as..." en "Locate".
- **Veiligheid**: het scherm komt van ohmydaw.com. De commando's werken daarom
  alleen binnen mappen die de gebruiker zelf koos (via een venster of de
  standaardmap). Die lijst staat in de app, niet op de pagina. Geen `..`, geen
  absolute paden van de pagina.

### In het scherm

- Een derde `ProjectBackend` naast `serverBackend` en `localBackend`:
  `folderBackend(path)`. Het Edit-venster praat al alleen met die tussenlaag, dus
  daar verandert weinig.
- Waar geluid gelezen en geschreven wordt (`putTake`/`getTake` in `EditWindow.tsx`,
  `comp.ts`, `nativePlayback.ts`) komt één laag tussen die per backend weet waar
  het geluid staat.
- Route `/studio/open?path=...` voor een project uit een map. De lijst recente
  projecten staat per computer (`ohmydaw-recent`, paden plus titel en datum).
- **Dev, mini en de headless tests** hebben geen Tauri. Daar blijft de huidige
  browseropslag (`localBackend`), zodat `verify:native`, `verify:parity` en de
  tests met Chromium blijven werken.

### Cloudmappen

Dropbox en iCloud kunnen een project half gesynchroniseerd hebben of twee
computers tegelijk laten schrijven.

- **Slotbestand** `.ohmydaw-lock` met computernaam en tijd, elke minuut ververst.
  Staat er een vers slot van een andere computer: "Dit project is open op
  JASPER-PC. Toch openen?" (eigen dialoog, nooit browser-UI).
- Ontbreekt een wav die het project noemt (nog niet gesynchroniseerd), dan is dat
  de bestaande "Missing audio" met "Locate". Binnen de projectmap zoekt de app
  eerst zelf.
- iCloud zet bestanden soms alleen in de cloud ("Optimize Mac Storage"). Lezen haalt
  ze op; dat kan even duren, het scherm moet daarop wachten en niet vastlopen.

## Overstap van bestaande projecten

- Op Projects: per project "Save to folder", en bovenaan "Move all to folders".
  Dat schrijft het projectbestand en zet het geluid uit de browseropslag als wav
  in `Audio Files`.
- **Het geluid staat alleen op de computer waar het is opgenomen.** Jaspers project
  "test" moet dus op zijn Windows-pc naar een map worden gezet. Daarna kan die map
  via de cloud naar de Mac.
- Projecten in een account: dezelfde knop, op de computer met het geluid. Wat in
  het account staat blijft eerst gewoon staan (alleen lezen).

## Wat er met accounts en de server gebeurt

- Projecten en takes gaan niet meer naar de server. De tabellen `songs` en `takes`
  blijven een tijd staan voor de overstap en gaan daarna weg (met een backup).
- Een account blijft voor bijzaken: je indeling en sneltoetsen op elke computer.
  Of dat genoeg reden is voor accounts, is een open vraag.
- Het werk van 1-12-2026 aan de Projects-lijst (50 per keer, zoeken op de server)
  is dan voor projecten niet meer nodig.

## Stappen

Elke stap is los uit te brengen en houdt de app werkend.

1. **Rust-kant** (app 0.15.0, klaar 1-12-2026): crate `project/` (`ohmydaw-project`,
   7 tests: namen, nieuw project, atomisch schrijven, versies, audio alleen in de
   eigen submappen, slot, gekozen mappen), commando's in `src-tauri/src/projects.rs`
   plus `engine_take_to_project`, vensters via `tauri-plugin-dialog` (alleen vanuit
   Rust), brug `src/lib/projectFiles.ts`. Standaardmap voorlopig `Music/OhMyDAW` op
   de Mac en `Documents/OhMyDAW` elders. Nog niets in het scherm.
2. **Nieuwe projecten in een map** (klaar 1-12-2026): `FolderProject` in
   `src/lib/folderProject.ts` (projectbestand in het geheugen, één schrijfactie
   tegelijk), `ProjectBackend` kreeg `putAudio`/`removeAudio`/`nativeTake` zodat het
   Edit-venster geluid nooit meer zelf in de browseropslag zet, `setAudioSource` in
   takeStore laat takes uit de map komen, route `/studio/file?path=` (`FileStudio`,
   met slot), Projects: Location, Open... en Recent (`src/lib/recentProjects.ts`).
   Getest met een nagebootste app in Chromium en WebKit (nieuw project, import,
   herladen, recent). Weggooien van een take laat het bestand op schijf staan.
   Oude projecten werken nog zoals nu.
3. **Afspelen van schijf** (app 0.16.0, klaar 1-12-2026): `engine_load_file` laat de
   motor een wav uit de map zelf lezen (`read_wav` in engine.rs, deelt door 2^(bits-1)
   zoals een browser, met test), alleen op de samplerate van de motor; anders gaat
   het zoals vroeger via het scherm. `AudioSource.location` vertelt waar een take
   staat. Exporteren gaat in een projectmap naar `Bounces` en toont de map
   (`saveBounce`). Nog niet: golfvormen uit het bestand (nu via het scherm) en Locate
   of "Search a folder" die zelf in de projectmap zoeken.
4. **Overstap** (klaar 1-12-2026, alleen webkant): `src/lib/moveToFolder.ts`, op
   Projects per oud project ⇥ ("Save to a project folder") en "Move all to folders".
   Zelfde project- en take-id's, geluid uit de browseropslag (of de server bij heel
   oude opnames); wat hier niet staat wordt gemeld en staat als missing in het
   project. Accountprojecten via de nieuwe `GET /api/songs/[id]`. Het oude project
   blijft staan; `ohmydaw-moved` verbergt het zolang de map bestaat. Getest met een
   nagebootste app.
5. **Opruimen** (akkoord Jasper 1-12-2026, eerste deel klaar): in de app met mappen
   (vanaf 0.15.0) gaan oude projecten niet meer open. Projects toont ze alleen nog om
   te verplaatsen (geen link), en `/studio/[id]` en `/studio/local/[id]` tonen
   `OldProjectGate` met "Move to a project folder". Dev, mini, de headless tests en
   apps van voor 0.15.0 werken nog zoals vroeger. **Nog niet**: de tabellen `songs` en
   `takes` weggooien. Die zijn de bron voor het verplaatsen van accountprojecten (Jaspers
   "test" moet nog op Windows) en voor apps die nog niet bijgewerkt zijn. Weggooien
   pas als niemand ze meer leest, na een backup.

6. **Sneller opslaan** (app 0.45.0, 3-12-2026). Gemeten met een project van 10.000
   regions (1,9 MB, `.qa-out/site/bigproject.mjs` en `--example writebench` in `project/`):
   `project::write` kostte 12 ms, waarvan 6 ms de json nagaan door de hele boom op te bouwen.
   Nu met `IgnoredAny` (1,4 ms), dus 8 ms in totaal. Het scherm stuurt het project als ruwe
   bytes (`project_write_raw`, pad en tijd in headers) in plaats van als json-string in de
   json van een commando (scheelt escapen heen en terug); een oudere app krijgt
   `project_write`. De atomische regel blijft: altijd het hele bestand, eerst een tijdelijk
   bestand met fsync, dan hernoemen. Een wijzigingslog naast het bestand zou sneller zijn,
   maar dan is het projectbestand niet meer in zijn eentje het project; bij 8 ms per opslag
   (na 700 ms stilte) is dat het niet waard. Herladen of sluiten binnen die 700 ms: de
   studio schrijft meteen (`flush`) en zet de wijziging ook in sessionStorage
   (`src/lib/saveRescue.ts`). Test: `.qa-out/site/folder-save.mjs`.

Elke stap: `verify:native`, `verify:parity`, de motortests, en een proef op Windows
en Mac met een project dat via een cloudmap verhuist.

## Risico's

- **Gegevensverlies bij schrijven.** Daarom atomisch schrijven en versies
  bewaren; een half geschreven projectbestand mag nooit het enige zijn.
- **Twee computers tegelijk** via de cloud. Het slot waarschuwt, maar kan het niet
  afdwingen.
- **Rechten op macOS.** Mappen buiten de eigen mappen van de gebruiker (externe
  schijven) kunnen om toestemming vragen. Zonder ondertekende app (geen Apple
  Developer ID) is dat lastiger te testen.
- **Grote opnames.** Nooit een hele wav door het scherm als dat niet hoeft: de motor
  leest en schrijft zelf.

## Open vragen voor Jasper

1. **Standaardmap**: `Music/OhMyDAW` op de Mac en `Documents\OhMyDAW` op Windows
   (zoals Logic en Pro Tools), of overal `Documents/OhMyDAW`?
2. **Extensie**: `.ohmydaw` voor het projectbestand?
3. **Accounts**: houden voor indeling en sneltoetsen, of helemaal weg zodra
   projecten in mappen staan?
4. **Overstap van oude projecten**: automatisch bij het openen voorstellen, of
   alleen met de knop?
