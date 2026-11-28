# makemusic als echte applicatie

Doel: een moderne DAW, een notatieprogramma (zoals Sibelius) en een tabprogramma
(zoals Guitar Pro) in één, met de lessen erin verweven. Alles wat een gewone DAW
kan, plus wat een DAW niet kan: je laten begrijpen wat je speelt.

## Eerlijk over latency

"Zonder latency" bestaat uit twee dingen die je los moet zien:

| | Wat het is | Browser | Desktop-app |
|---|---|---|---|
| **Uitlijning** | Je opname staat precies op de tel | Kan nu al: de rondgang wordt gemeten en weggerekend | Idem, en de geluidskaart meldt zijn eigen vertraging betrouwbaarder |
| **Meeluisteren** | Je hoort jezelf terwijl je speelt | Altijd 20 tot 40 ms achter, niet op te lossen | 3 tot 6 ms met ASIO (Windows) of CoreAudio (Mac) bij een buffer van 64 monsters: niet te horen |

Met een kaart die zelf kan meeluisteren (direct monitoring, zoals een FM9) maakt
het voor het meeluisteren niet uit. Zonder zo'n kaart is een desktop-app de enige
manier om jezelf zonder hoorbare vertraging te horen.

## Besluit (2026-11-28)

- **Meteen een desktop-app** voor Windows, Linux en Mac, liefst ook op oudere
  versies. De webversie blijft bestaan voor delen en de liedjeskaart, maar het
  opnemen en mixen gebeurt in de desktop-app.
- **Eigen motor**, geen openDAW (AGPL). Notatie en tab via alphaTab (MPL-2.0).

### Welke systemen haalbaar zijn

| | Ondergrens | Waarom daar |
|---|---|---|
| Windows | 10 | Rust zelf ondersteunt Windows 7 en 8 niet meer, en WebView2 ook niet |
| macOS | 10.15 of 11 | Tauri gebruikt de ingebouwde WebKit; nog na te gaan welke van de twee |
| Linux | Ubuntu 22.04, Debian 12 en vergelijkbaar | Tauri 2 heeft webkit2gtk 4.1 nodig |

Valkuil: de nieuwste cpal (0.18) vraagt op de Mac macOS 14.2 voor CoreAudio.
Voor oudere Macs moet de motor een oudere cpal of rechtstreeks coreaudio-rs
gebruiken. Dat wordt getest voordat er op gebouwd wordt.

Bouwen: de Mac-versie op de Mini, Windows en Linux via GitHub Actions
(`FROMJASP/makemusic`), zodat niemand drie computers hoeft te hebben.

Een standaard-DAW-ding dat hierdoor binnen bereik komt: **plug-ins laden**
(VST3, CLAP, op de Mac ook AU). Dat kan alleen in een desktop-app.

## Ontwerp (besloten 2026-11-28)

- **Pro Tools-achtig**: een Edit- en een Mix-venster, dicht en klein, knoppen
  met licht reliëf, groene tellers, inserts en sends A-E, I/O, AUTO, faders
  met dB-schaal, zwevende plug-in-vensters. Geen spelmenu, geen kaartjes-UI.
- **Lettertype Inter**, ook voor de tellers (met vaste cijferbreedte).
- **Engels én Nederlands**; het bord en de DAW-termen zijn in het Engels uitgewerkt.
- **De muziekkennis zit in de DAW**, niet ernaast: een Key- en Chords-ruler,
  een Theory-zijpaneel naast Clips, en makemusic-plug-ins (Chord, Tuner) in de
  inserts. Onderin tabbladen Tab, Notation, MIDI Editor, Chord Grid.
- Het bord: tabblad DAW in de hub (zie CLAUDE.md).

## Opbouw: één scherm, twee motoren

```
┌──────────────────────────────────────────────────────────┐
│  Scherm (React): tijdbalk, mixer, notatie/tab, lessen     │
└───────────────┬──────────────────────────────────────────┘
                │  één berichtenprotocol (afspelen, opnemen,
                │  sporen, effecten, meters, tijdpositie)
      ┌─────────┴──────────┐
      ▼                    ▼
 Browsermotor          Desktopmotor (later)
 AudioWorklet +        Tauri + Rust (cpal):
 SharedArrayBuffer     ASIO, CoreAudio, kleine buffers
 werkt overal          voor wie laag wil meeluisteren
```

- Het scherm praat nooit rechtstreeks met Web Audio, alleen met "de motor".
  Daardoor kan de desktopmotor later worden ingeschoven zonder het scherm om te
  bouwen.
- De browserversie blijft de voordeur: link delen, inloggen, meteen spelen.

## Bouwstenen

| Wat | Keuze | Licentie | Waarom |
|---|---|---|---|
| Notatie en tab | **alphaTab** | MPL-2.0 (mag in gesloten software) | Leest Guitar Pro 3 t/m 8 en MusicXML, tekent noten en tab, speelt af met SoundFont, exporteert GP, MIDI en WAV |
| Instrumentklanken | SoundFont via alphaTab, later sampler in de motor | vrije SoundFonts | Piano, bas, drums, strijkers voor covers |
| DAW-motor | **zelf bouwen** op AudioWorklet | eigen | openDAW is goed maar AGPL: dan moet heel makemusic open source, of een commerciële licentie |
| Desktop | Tauri 2 + Rust (cpal) | MIT/Apache | Klein, gebruikt dezelfde webinterface, ASIO en CoreAudio |
| Toonhoogte, stemmen | eigen (YIN) | eigen | Staat er al, getest |
| Theorie | eigen | eigen | Staat er al, met `verify:theory` |

## Wat de DAW moet kunnen

**Basis** (wat iedere DAW heeft):
- Tempo- en maatsoortkaart: wisselingen midden in een stuk (4/4 naar 6/8, ritardando).
- Klik met eigen geluid, aftellen, alleen klik tijdens het aftellen.
- Audiosporen: opnemen (mono/stereo, kanaalkeuze), takes, comp, fades, knippen, verplaatsen, uitrekken.
- MIDI-/notatiesporen: invoeren via toetsenbord, muis, MIDI-keyboard of gitaar (toonhoogte herkennen).
- Mixer: volume, pan, mute, solo, sends, effecten (EQ, compressor, galm, delay, versterker-simulatie).
- Automatie, markers, lussen, ongedaan maken over alles heen.
- Exporteren: WAV, MP3, MIDI, Guitar Pro, MusicXML, PDF van de partituur.

**Wat het beter maakt dan een DAW:**
- Akkoordspoor en toonsoortspoor die de rest begrijpt: een notatiespoor weet welke trap een noot is.
- Notatie, tab en audio van hetzelfde stuk naast elkaar, gelijk lopend.
- Bij elke greep en elk akkoord meteen: welke noten, welke rol, waar nog meer op de hals.
- Lessen en quests die in je eigen stuk werken, niet in een los oefenscherm.

## Projecten en opslaan (zoals een DAW)

- **Een project is een map op je schijf** (desktop): `project.json` met tempo-
  en maatsoortkaart, toonsoorten, delen, akkoorden, tekst, sporen, mixer en de
  comp, plus een map `audio/` met de opnames als wav. Verplaatsen of back-uppen
  is gewoon de map kopiëren.
- **Bestand-menu**: nieuw, openen, recent, opslaan, opslaan als, project
  verzamelen (alle bestanden in de map halen), importeren (Guitar Pro,
  MusicXML, MIDI, audio), exporteren (wav, mp3, losse sporen, MIDI, GP, PDF).
- **Automatisch bewaren** elke paar seconden naar een herstelbestand, en
  "opslaan" schrijft het echte project. Bij openen na een crash: herstellen
  aanbieden.
- **Ongedaan maken** over alles heen, ook na opslaan, zolang het project open is.
- **Versies**: bij elke keer opslaan een momentopname, zodat je terug kunt naar
  gisteren.
- In de browser hetzelfde model, maar bewaard in de browser (zoals nu) met
  export en import van de projectmap als zip.

## Liedjes uitvogelen, samen

Een liedje is een gedeelde kaart waar iedereen aan kan bijdragen, zoals een wiki
met stemmen.

```
Liedje (Spotify-id, ISRC, titel, artiest, duur)
 ├─ Feiten: toonsoort, tempo, maatsoort        ← elk met bron en stemmen
 ├─ Delen: intro, couplet, refrein met tijden  ← gesynchroniseerd met Spotify
 ├─ Akkoorden per maat, met greep              ← versies, de beste bovenaan
 ├─ Tekst                                      ← van LRCLIB, aan te passen
 └─ Uitwerkingen van gebruikers                ← jouw cover, jouw tab
```

- **Elke waarde heeft een bron**: GetSongBPM, LRCLIB, of een gebruiker. Wat van
  buiten komt is een voorstel, geen waarheid.
- **Bevestigen met je oren**: wie een akkoord naspeelt boven het liedje en "klopt"
  drukt, telt als stem. Wie een fout ziet, stelt een andere versie voor.
- **Zie wat anderen al hebben**: zoek je een liedje, dan zie je of iemand het al
  heeft uitgevogeld en hoeveel mensen het bevestigden. Je kunt kiezen om het
  eerst zelf te doen en pas daarna te vergelijken; anders leer je niets.
- **Tekst**: LRCLIB als begin, zelf aanpassen mag, en wie zelf een liedje
  schrijft begint met een lege tekst. Zelf geschreven teksten blijven van jou.

Let op: songteksten zijn auteursrechtelijk beschermd. Teksten die gebruikers
openbaar met elkaar delen is juridisch iets anders dan voor jezelf naast je
spel zetten. Voorstel: een aangepaste tekst van een bestaand liedje alleen voor
jezelf; gedeeld worden alleen de tijden en de akkoordplaatsing, niet de tekst
zelf (die haalt ieders app opnieuw bij LRCLIB).

## Spotify

Jasper heeft Premium, dus de Web Playback SDK werkt: het liedje speelt in de app,
we kunnen springen, een stuk in lus zetten en het tempo van de tijdbalk erop
afstemmen. Het geluid zelf krijgen we niet (DRM), dus geen analyse en niet
opnemen. Voor anderen geldt de grens van vijf testgebruikers tot er extended
access is.

## Stand (2026-11-28)

Staat er: de Tauri-app om de bestaande schermen, een Rust-motor die apparaten
opsomt, een klik speelt met tempo- en maatsoortwisselingen, rechtstreeks laat
meeluisteren en opneemt naar wav, met de opname uitgelijnd op de tijdbalk via
de tijdstempels van de driver. Op de Mini: 3,6 ms uitgangsvertraging bij een
buffer van 64. Nog niet getest met een echte ingang (de Mini heeft er geen),
niet op Windows of Linux, en niet op een oude Mac.

## Volgorde van ombouwen

1. **Fundament**: Tauri-schil om de bestaande app, Rust-motor die apparaten
   opsomt, een klik speelt en opneemt met gemeten rondgang. Motorprotocol,
   tempo- en maatsoortkaart. De huidige opnamecode verhuist erin.
2. **Accounts en de gedeelde liedjeskaart** (database, stemmen, bronnen).
3. **Spotify plus LRCLIB plus GetSongBPM** in de speurtocht.
4. **Notatie en tab** met alphaTab, gekoppeld aan de tijdbalk.
5. **Mixer en effecten**, export.
6. **Plug-ins** (VST3, CLAP, AU).
7. Nieuw ontwerp over alles heen, met wat van specialforce en 1plek bruikbaar is.
