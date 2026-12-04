# Notatie en tab

Plan (4-12-2026) voor een notatie- en tabeditor op MIDI-blokken. `docs/architectuur.md` noemde het al als doel:
een DAW, een notatieprogramma en een tabprogramma in één. De noten blijven `MidiClip.notes` (`src/lib/midi.ts`);
notatie en tab zijn een andere weergave en een andere manier van invoeren, geen tweede bron.

## Hoe anderen het doen

| Programma | Bron | Weergave | Wat we overnemen |
|---|---|---|---|
| **Logic Score** | MIDI-regions | per region of spoor, "display quantize" en "interpretation" per staff style; de noten zelf blijven zoals gespeeld | weergave los van de noten; staff styles (piano met twee balken, gitaar 8vb, tab) |
| **Cubase Score** | MIDI-parts | "Display Quantize" (noten en rusten apart, auto-triolen, "clean lengths", "no overlap"); spelling per noot overschrijven ("enharmonic shift") | instellingen per spoor; enharmonisch per noot, alleen als weergave |
| **Dorico** | eigen partituur, de noten zijn muzikale objecten | spelling uit de toonsoort en de richting van een lijn; ritmes netjes gesplitst volgens de maatsoort; Bravura (SMuFL) als lettertype | spellingsregels, ritmeverdeling volgens de maatsoort, Bravura |
| **Guitar Pro** | eigen partituur met snaar en fret per noot | notenbalk en tab onder elkaar; een noot kiest bij invoer een snaar, Alt+pijl zet hem op een andere snaar met hetzelfde geluid | snaar en fret per noot, verplaatsen naar een andere snaar zonder toonhoogte te veranderen |

Les: Logic en Cubase houden de gespeelde noten heel en maken de partituur netjes bij het tekenen. Dat past bij ons:
een blok blijft klinken zoals je het speelde, de notatie toont het leesbaar.

## Weergave: eigen SVG met Bravura

| Keuze | Licentie | Oordeel |
|---|---|---|
| VexFlow 5 | MIT | goede graveerregels, maar tekent een hele balk in één keer; slepen en klikken per noot moet je er zelf omheen bouwen, en de lay-out is moeilijk precies te sturen |
| OpenSheetMusicDisplay 3 | BSD-3-Clause | leest alleen MusicXML en tekent het met VexFlow; geen bewerken |
| alphaTab 1.9 | MPL-2.0 | notatie en tab, leest Guitar Pro 3 tot 8 en MusicXML; groot (een eigen model en speler), bewerken via zijn eigen model |
| Verovio 6 | LGPL-3.0-only | MEI-gericht, WebAssembly, geen bewerken |
| **Eigen SVG, glyphs uit Bravura** | Bravura: SIL OFL 1.1 | gekozen |

Waarom eigen: de editor moet per noot klikken, slepen en tekenen, 60 keer per seconde de playhead tonen zonder React,
en dezelfde regels volgen als de piano roll (raster, toonsoort, undo, sneltoetsen). Wat we nodig hebben is begrensd:
één of twee balken per spoor, akkoorden, rusten, verbindingsbogen, waardestrepen (beams), triolen, voortekens,
sleutels, voortekening, maatsoort. Glyphs komen uit Bravura (SMuFL-codepunten), dus het ziet eruit als echte
notatie zonder dat we vormen tekenen. OFL mag in onze AGPL-app, het lettertype zelf blijft OFL (staat in
`THIRD-PARTY-LICENSES.md`). alphaTab houden we voor het lezen van Guitar Pro (stap 4), lui geladen.

Rekenwerk zonder React, in `verify:theory`:

- `src/lib/notation/spell.ts`: spelling (letter, voorteken, octaaf) per noot.
- `src/lib/notation/rhythm.ts`: weergave-kwantiseren, noten en rusten verdelen in de maat, triolen, waardestrepen.
- `src/lib/notation/layout.ts`: balken, maten, x-posities, hoogte op de balk, stokken.
- `src/lib/notation/tab.ts`: snaar en fret per noot.

Scherm: `ScoreEditor.tsx` (notatie, tab of allebei), als paneel onderin of los, zoals de piano roll
(`StudioState.midiFloat`); `score.css`.

## Spelling

Bron is de toonsoort op die plek (`keySegments` en `keyAtBeat` in `keySnap.ts`) en `scaleSpelling` in `theory.ts`.

1. **Laddertonen** krijgen de spelling van de ladder: in F# majeur E#, in Eb mineur Cb.
2. **Andere tonen** zijn een laddertoon met een kruis of een mol erbij. Welke van de twee:
   - in mineur de verhoogde 6 en 7 altijd als kruis van die trap (A mineur: F# en G#, C mineur: A natuurlijk en B natuurlijk);
   - in een lijn die stijgt naar de volgende noot een kruis, dalend een mol (C majeur: C C# D, maar D Db C);
   - anders de kant van de voortekening (kruistoonsoorten kruis, moltoonsoorten mol, C majeur en A mineur kruis);
   - nooit twee keer dezelfde letter in een akkoord als het anders kan.
3. **Overschrijven per noot**: `Note.spell` is de gekozen letter (0 C tot 6 B; F# als Gb is 4), niet een verschuiving:
   die bleef niet staan als de standaard door de richting veranderde. Alleen weergave en MusicXML; een andere
   toonhoogte haalt hem weg.
4. **Voortekens in de maat**: een voorteken geldt tot de maatstreep en voor dezelfde letter in hetzelfde octaaf; een
   herstellingsteken als de voortekening of een eerder voorteken iets anders zei.
5. **Waarschuwingsvoortekens** (`cautionaryInBar`), zoals Dorico en MuseScore standaard: had de maat ervoor een
   voorteken op dezelfde letter in hetzelfde octaaf, dan krijgt de eerste noot daarvan in deze maat zijn voorteken
   tussen haakjes, ook als hij gewoon de voortekening volgt (F# in maat 1, F in maat 2: een herstellingsteken tussen
   haakjes; in G een F en daarna een F#: een kruis tussen haakjes). Alleen de maat direct erna, niet in een ander
   octaaf; het laatste voorteken van de maat ervoor telt. Het vervolg van een boog over de maatstreep telt als de
   eerste (een latere noot met die letter krijgt dan een gewoon voorteken). MusicXML: `<accidental cautionary="yes" parentheses="yes">`.
   **Per noot** (notatielijst 3 stap 4): `Note.accShow` overschrijft de regels voor die kop (`forcedAcc` in score.ts),
   menu Accidental op een noot: Auto, Show (altijd, zonder haakjes), ( ) (tussen haakjes) of Hide (nooit). Verbergen laat
   de stand van de maat staan: een volgende noot op die letter rekent alsof het teken er stond. Niet op drums. MusicXML:
   schrijven zoals het getekend wordt (verborgen: geen `<accidental>`); lezen vergelijkt wat het bestand toont met wat
   onze regels zetten (`settleAccidentals`, buildScore over de maten van het bestand, ook `print-object="no"` en
   `bracket`): wat anders is wordt een eigen keuze. Tests: `verify-cautionary.ts`, `verify-musicxml.ts`, headless `accshow.mjs`.
   **Boog en spelling** (fout gevonden met een rondgang van willekeurige stukken door MusicXML, 0.175.0): het vervolg van
   een boog neemt de spelling van het begin over (`prevHeads` in `voiceEvents`). Daarvoor werd een losse Ab in C die over
   de maatstreep naar G liep daar een G#, en las een ander programma twee verschillende noten.

Elk geval komt eerst met de hand uitgeschreven in `scripts/verify-notation.ts` (alle 24 toonsoorten, de
chromatische ladder op en neer in een kruis- en een moltoonsoort, de verhoogde 6 en 7 in mineur), daarna pas de code.

## Schuine strepen

`Note.slash`: de noot staat als schuine streep op de middelste lijn (ritme zonder toonhoogte, voor begeleiding), met
het steeltje omhoog. Een stuk is pas een streep als al zijn noten het zijn; een streep telt niet mee voor voortekens.
In de editor zet / de gekozen noten (steeds het hele akkoord) als strepen en terug, of "Rhythm slashes" in het menu
op een noot. De breedtes van de koppen zijn gemeten (zwart 2,13, half 3,12, heel 3,92 ruimtes); de streep staat
rechts tegen het steeltje. MusicXML: elke noot met zijn toonhoogte en `<notehead>slash</notehead>`, terug als
`slash`. Guitar Pro: alphaTab leest die kop als notestijl (U+E100 tot U+E103); de schrijver maakt daar een slag met
strepen van (`beat.slashed`) en de lezer zet `slash` op de noten van zo'n slag.

## Weergave-kwantiseren (de noten blijven zoals ze zijn)

Zoals Display Quantize in Cubase en Logic: per spoor `TrackSpec.score` met `q` (kleinste waarde: 1/4 tot 1/32),
`tuplets` (triolen herkennen aan of uit), `clean` (een noot loopt door tot de volgende als het gat kleiner is dan
een stap, zoals "clean lengths"), `noOverlap` (een noot stopt waar de volgende begint, zodat er geen tweede stem
nodig is). Het rekenwerk maakt uit de noten een lijst gebeurtenissen per maat (noot, akkoord of rust, met waarde en
verbindingsboog), op de tellen van de maatsoort uit de tempokaart (`timeMap`, `meterAt`):

- begin en eind naar het dichtstbijzijnde rasterpunt, triolen als drie gelijke stukken dichter bij het gespeelde
  liggen dan het binaire raster;
- noten over een maatstreep worden gesplitst met een boog; binnen de maat volgens de maatsoort (in 4/4 niet over
  het midden van de maat behalve hele en gepunteerde waarden die op een tel beginnen; in 6/8 per drie achtsten);
- rusten op dezelfde manier, zo groot mogelijk per tel;
- waardestrepen per tel (in samengestelde maatsoorten per gepunteerde tel).

Een sleep of klik in de editor werkt op de echte noot: wie een noot op tel 2 zet, zet `start` op die tel. Een
gespeelde noot die 7 ms te vroeg was, blijft 7 ms te vroeg tot je hem aanraakt of Q gebruikt.

## Balken en sleutels

- Sleutel uit het bereik van het spoor: gemiddelde toonhoogte onder E3 een F-sleutel, anders een G-sleutel;
  `TrackSpec.score.staff` kiest ook `grand` (piano: splitsing op C4, aan te passen), `guitar` (G-sleutel 8vb,
  klinkt een octaaf lager dan genoteerd) en `bass` (F-sleutel 8vb).
- Maatstrepen en maatsoort uit de tempokaart (`SongData.meters`), voortekening uit de delen (`keySegments`).
- Zelfde tijd als de tijdlijn: maat 1 van de partituur is maat 1 van het stuk, de playhead loopt mee.

## Twee stemmen

- Een balk kan twee stemmen hebben: stem 1 met steeltjes omhoog, stem 2 omlaag, elk met zijn eigen ritme, rusten en
  bogen (zoals Dorico en MuseScore). Een maat zonder noten in stem 2 staat er gewoon, met steeltjes naar de plek.
- Per noot een eigen keuze (`Note.voice`), of vanzelf (`TrackScore.voices`): begint een noot terwijl een eerder begonnen
  noot nog klinkt (allebei meer dan een halve rasterstap), dan gaat de lagere van de twee naar stem 2. Zo staat een
  doorklinkende bas onder een melodie en een liggende bovenstem boven een binnenstem; een akkoord blijft samen.
- Rusten van stem 1 staan hoger, van stem 2 lager; liggen de stemmen een secunde of minder uit elkaar, dan schuift stem 1
  een kop naar rechts. Een secunde in een akkoord volgt de vaste stokrichting.
- MusicXML schrijft per balk voice 1 en 2 (op de tweede balk 5 en 6) met een backup ertussen; lezen neemt de eerste stem
  van een balk als stem 1 en elke andere als stem 2. Guitar Pro via alphaTab net zo. Tab only toont het ritme van stem 1.
- Nog niet: meer dan twee stemmen, een stem over twee balken van een piano.

## Dynamiek en articulaties

De aanslag is de waarheid; het teken volgt eruit (`src/lib/notation/dynamics.ts`). Banden rond de waarden van Guitar Pro
en Sibelius: pp 33, p 49, mp 64, mf 80, f 96, ff 112, de grens halverwege. Een teken staat bij de eerste noot en waar het
niveau wisselt en minstens twee aanslagen blijft (of op de laatste noot), zodat een toevallig harder nootje geen teken
krijgt. Een rij van drie of meer aanslagen die steeds minstens 3 harder of zachter wordt en samen minstens 12 verschuift,
wordt een crescendo of decrescendo met het nieuwe teken aan het eind. Alles even hard (ingetikt) geeft niets. Een teken
kiezen in het menu op een noot zet de aanslag van de gekozen noten; de knop mf zet de tekens uit (`TrackScore.dynamics`).

Articulaties komen uit de expression map van het spoor: de naam zegt het teken (staccato, spiccato en short worden een
punt, staccatissimo, accent, marcato, tenuto, tremolo), pizzicato wordt de tekst pizz. en bij het ophouden arco.

MusicXML: `dynamics`, `wedge` en `words` als `direction` tussen de noten van stem 1, vlak voor de noot waar ze bij
horen (alphaTab en Guitar Pro lezen ze per slag; met een offset vooraan de maat zette alphaTab alles op het laatste
teken). Articulaties in `notations`. Lezen: een noot zonder `dynamics`-attribuut krijgt de aanslag van het laatste
teken ervoor. Guitar Pro: de dynamiek per slag gaat mee naar de TAB-balk die blijft.

## Liedtekst

Eén lettergreep per noot (`Note.lyric`), op de bovenste noot van elk begin in stem 1 van de bovenste balk. Loopt het
woord door, dan eindigt de lettergreep op "-" (zoals je typt in MuseScore en Sibelius); onder de balk staat hij zonder
streepje, met een streepje tussen de lettergrepen van één woord. Typen: L op een noot, spatie of Tab naar de volgende,
"-" naar de volgende binnen het woord, Shift+Tab terug, Backspace in een leeg veld wist en gaat terug, Enter klaar.
Dubbelklik op een lettergreep bewerkt hem. "Lyrics from" in het notenmenu zet een notitie uit het Notes-paneel op de
noten vanaf die noot: woorden op spaties, lettergrepen op "-", een losse "_" slaat een noot over (melisme), kopjes en
regels tussen haken tellen niet (`src/lib/notation/lyrics.ts`); een woord dat op "-" eindigt loopt door.

**Verlengstrepen**: een lettergreep die op "_" eindigt houdt aan over de begins erna zonder lettergreep (`extenders`):
een lijn van na de tekst tot het eind van de kop van de laatste zo'n noot. Typen: "_" zet hem en laat de volgende noot
leeg, typen gaat verder op de noot daarna; "_" in een leeg veld houdt nog een noot langer aan. In een tekst: "Love _ me".

**Coupletten**: couplet 1 is `Note.lyric`, 2 en verder `Note.verses` (null is geen lettergreep), elk een eigen regel
onder de vorige met het nummer voor de eerste lettergreep ("1.", "2.") zodra er meer dan één is. Pijl omlaag en omhoog in
het invoerveld gaan naar hetzelfde begin in het volgende of vorige couplet (tot 6). "Lyrics from" met kopjes "# Verse 1",
"# Verse 2" (of Couplet, Vers, Strophe) zet elk couplet op zijn regel (`versesFrom`); andere kopjes tellen niet.

MusicXML: `lyric number="n"` per couplet met `syllabic` (single, begin, middle, end), `text` en `<extend/>` voor een
verlengstreep; lezen neemt elk couplet (zonder number de volgorde), een `extend type="stop"` zonder tekst is geen
lettergreep. Guitar Pro: een regel per couplet (`beat.lyrics`).
Guitar Pro (alphaTab) kent alleen de tekst per slag: het streepje gaat in de tekst mee ("Hap-"), zoals in Guitar Pro.

## Afdrukken en PDF

Titelmenu "Print score…" (`ScorePrint.tsx`): alle partijen met noten (MIDI-blokken en drumkits, via `songToXml`)
als één doorlopend blok per partij, tot de laatste maat met muziek. A4 staand, marges 15 mm, schaal 0,7 (een
notenbalk ruim 7 mm). De titel van het project boven de eerste partij, elke partij op een nieuwe pagina met zijn naam.
Maten per regel (`breakSystems` in `src/lib/notation/pages.ts`): een maat is vaste ruimte (sleutel en voortekening aan
het begin van elk systeem, de maatsoort waar hij verandert) plus lengte maal ruimte per kwartnoot (`printPpq`: 2,2
ruimtes voor de kortste noot, tussen 36 en 120); een systeem neemt maten zolang ze passen en wordt uitgevuld, het laatste
alleen als het driekwart vol is. ScoreEditor tekent elk systeem met prop `print` (alleen die maten, eigen ruimte, geen
knoppen). In de app opent het commando `print_window` (`WebviewWindow::print`) het printvenster van het systeem, met
"Bewaar als PDF"; een oudere app of de browser `window.print`. Ook in het macOS-menu: File > Print score… (`file:printScore`).

Met meer dan één partij komt eerst de **partituur**: per systeem alle partijen onder elkaar, dezelfde maten en ruimte per
kwartnoot (de kortste noot van allemaal), links de namen (eerste systeem heel, daarna kort: tot vijf letters heel, anders
drie en een punt) en een accolade met haakjes plus een streep aan het begin over alle balken. Een drumbalk houdt daar de
ruimte van de voortekening (`print.align`), zodat de maatstrepen onder elkaar staan; los heeft hij die niet. Daarna elke
partij los, met titel en naam.

**Pagina's verdelen we zelf** (`paginate` in pages.ts): de printfunctie kende geen paginanummers die ook in de webweergave
van de Mac-app werken (`@page`-randen). Eerst wordt alles verborgen getekend en lezen we per systeem de hoogte en de
bovenste en onderste lijn (`data-st`, `data-sb` op `svg.scsys`); dan vakken van 1000 px (A4 min de marges, iets eronder)
met onderaan het nummer, per deel geteld ("2", "Bass · 1"). Een blok breekt nooit, titel en naam blijven bij hun eerste
systeem, een partij begint op een nieuwe pagina.

## Drums

Een percussiebalk (`Clef` `perc`, `StaffKind` `drums`): plekken zoals op de G-sleutel, maar elke plek is een klank uit
de General MIDI-map, met de kop en plek die Guitar Pro, MuseScore en Sibelius standaard gebruiken
(`src/lib/notation/drums.ts`, `DRUM_PLACES`): bassdrum F4 (35, 36), snare en side stick C5, toms G4 A4 B4 D5 E5,
hihat G5 met een x (open: een rondje erboven), hihat met de voet D4 met een x, ride F5 met een x (bell een ruit),
crash A5 met een x, china en splash B5. Een klank zonder plek staat in het midden met een x. Geen voortekening en
geen voortekens. De voeten (bassdrum, hihat met de voet) in stem 2 met de steeltjes omlaag, de handen in stem 1
omhoog; een eigen keuze per noot (`Note.voice`) geldt ook hier. Een maat met alleen handen houdt de steeltjes
omhoog, ook boven de middelste lijn.

Een spoor met de drumkit krijgt de percussiebalk vanzelf (knop Drums in de kop kiest hem ook). Klikken op de balk
zet de klank van die plek (`drumAtStep`; tussen twee plekken de hogere), pijl op en neer gaat naar de volgende plek
met een klank (`drumStepMove`), slepen ook.

MusicXML: percussiesleutel, `<unpitched>` met de plek, per klank een `<score-instrument>` en `<midi-instrument>`
op kanaal 10 met `<midi-unpitched>` (GM-noot plus een), de kop in `<notehead>` (x, circle-x, diamond) en de open
hihat als `<technical><open/>`. Lezen neemt de GM-noot van het instrument, anders de klank op die plek. Guitar Pro:
alphaTab geeft per drumnoot de GM-noot van zijn articulatie; schrijven gaat via ons MusicXML. Export en afdrukken
nemen een drumkit mee, met zijn patroonblokken (elke slag een zestiende). Een geïmporteerde drumpartij komt op een
spoor met de drumkit (een nieuw spoor als het doelspoor een ander instrument heeft).

Speelwijzen (notatielijst 3 stap 3, `drumGestures`): een slag met aanslag tot 40 (`GHOST_VEL`) is een ghost note
(kop tussen haakjes, telt niet mee voor de dynamiek); een zachtere slag op dezelfde klank tot een zestiende ervoor
(`FLAM_Q`) is een flam (voorslag met streep, de voorslag zelf verdwijnt uit de balk); drie of meer slagen op gelijke
afstand van hooguit een achtste, elk niet langer dan die afstand, zijn een roffel: één noot met tremolostreepjes
(1/8 één, 1/16 twee, 1/32 drie). Menu op een noot: Ghost note (aanslag 30 en 90), Flam (`flamHit`), Roll (`rollHits`,
32sten; nog eens wordt weer één noot). Een drumpatroonblok krijgt zijn echte stapgrootte (`patternScoreNotes`): plekken
zonder swing, een slag houdt aan tot de volgende in dezelfde stem, hooguit tot het eind van de tel. MusicXML schrijft
`<notehead parentheses="yes">`, `<grace slash="yes"/>` en `<tremolo type="single">`, en leest ze terug; Guitar Pro leest
ghost notes, voorslagen en tremolo picking. Tests: `verify-drumscore.ts`, `verify-musicxml.ts`, `verify-gp.ts`, headless
`drumgest.mjs` (`DEVLOG=1`).

## Tab

- Aan in de kop met Tab: onder de notatie of alleen tab (`TrackSpec.score.tab`). Stemming per spoor
  (`TrackSpec.score.tuning`, id uit `tunings.ts`; standaard gitaar, bas bij de balk Bass guitar), `capo` erbij. Met tab
  en de balk op Auto staat de notatie in de sleutel van het instrument (gitaar of bas 8vb), zoals Guitar Pro.
- Per noot `Note.tab = { s, f }` (snaar 1 is de hoogste, zoals gitaristen tellen; omzetten op één plek, zoals
  `stringRow` in caged.ts) als je het zelf kiest; anders rekent `tab.ts` een snaar uit:
  - alleen snaren waarop de toon past (0 tot 24 frets);
  - een akkoord een snaar per toon, binnen een span van vier frets (open snaren tellen niet mee);
  - over de hele lijn zo weinig mogelijk verschuiven van de hand (kortste pad over posities, zoals Guitar Pro
    en TuxGuitar dat doen), met een kleine voorkeur voor lage frets en open snaren.
- In de editor: Alt+Shift+pijl op/neer zet een noot op een andere snaar met hetzelfde geluid (Alt+pijl is al de
  halve toon); klik op een getal en typ de fret (twee cijfers kort na elkaar is 12; de toonhoogte verandert dan wel);
  klik op een lege snaar zet daar een open noot. Klinkt een gekozen snaar en fret na een transpose niet meer, dan telt
  `tab` niet en rekent hij opnieuw; een andere toonhoogte in de notatie haalt hem weg. Een boog krijgt geen tweede
  getal.
- Alleen tab zet het ritme onder de onderste snaar, zoals Guitar Pro: een steeltje omlaag per stuk (een halve een
  kort, een hele geen), waardestrepen per tel zoals op de notenbalk, vlaggetjes, punten, rusten in de tab en een 3
  onder een triool. Het vervolg van een boog houdt zijn steeltje (het ritme blijft leesbaar) maar krijgt geen getal.
- Controles met de hand: de hele hals van `TUNING` in caged.ts (al in verify:theory), een C-majeur-ladder in de
  eerste positie, een open E-akkoord, drop D, bas met vier en vijf snaren.

## MusicXML en Guitar Pro

- **MusicXML 4.0** (W3C Community Final Specification Agreement: vrij te implementeren; gebouwd, zie CLAUDE.md).
  Eigen schrijver en lezer (`src/lib/notation/musicxml.ts`, de XML-lezer van `dawproject.ts`; tekst van bladeren via
  `withText`). Export (titelmenu, "Export as MusicXML…"): een part per spoor met MIDI-blokken (een drumkit als
  percussiebalk, zie Drums), precies
  zoals de editor het tekent (`buildScore`: spelling, weergave-kwantiseren, bogen, rusten, triolen), `divisions` 48
  (dekt 1/64, triolen tot 1/32 en punten), sleutel, voortekening en maatsoort met hun wisselingen, tempo (geen ramps),
  aanslag als `dynamics`, het MIDI-instrument (vleugel, gitaar, bas). Tab als een eigen TAB-balk onder de notenbalk,
  zoals Guitar Pro en MuseScore hem schrijven: dezelfde noten met `<technical><string><fret>`, `staff-lines`, stemming
  en capo in `<staff-details>` (in 0.158.0 stond tab nog op de notenbalk zelf; alphaTab las de stemming dan fout). De
  fret telt vanaf de capo, zoals in de editor. De lezer kent beide vormen: een TAB-balk naast een notenbalk geeft zijn
  snaar en fret aan dezelfde noot, een bestand met alleen een TAB-balk geeft die noten. Import (slepen op een spoor
  of + New track): per part een MIDI-blok, de eerste op dit spoor, de rest op nieuwe sporen, met balk, tab en
  spelling (`Note.spell` is de letter uit het bestand). Een leeg project op maat 1 neemt tempo, maatsoort en toonsoort
  over. Bogen worden één noot, akkoorden, backup en forward, opmaat; versieringsnoten vallen weg; score-timewise niet.
  Unisono (app 0.201.0): twee gelijke noten in een akkoord (een gitaar op twee snaren) houden elk hun eigen boog. Per
  balk, stem en toon is er een rij open bogen; een vervolgnoot hoort bij de open noot die precies daar ophoudt, op
  dezelfde snaar als die er is, anders de eerste. Daarvoor kreeg de tweede boog de eerste en bleef de rest los.
  Ook `.mxl` (zip, via `META-INF/container.xml`). Controles en rondgang in `scripts/verify-musicxml.ts`, headless
  `.qa-out/site/musicxml.mjs`.
- **Guitar Pro** (gebouwd, zie CLAUDE.md): er is geen openbare specificatie. GP3 tot GP5 zijn binair, GP6 (`.gpx`) een eigen compressie,
  GP7 en GP8 (`.gp`) een zip met `Content/score.gpif` (XML). alphaTab (MPL-2.0) leest ze allemaal en schrijft GP7.
  MPL-2.0 is copyleft per bestand en mag naast AGPL; alleen gewijzigde alphaTab-bestanden zouden open moeten (dat
  zijn ze toch). Plan: importeren via alphaTab, lui geladen, het alphaTab-model omzetten naar sporen en MIDI-blokken
  met tab per noot; exporteren via de GP7-schrijver van alphaTab als de omzetting heen en terug klopt, anders
  alleen import. Nagemeten: heen en terug klopt (noten, bogen, triolen, tab, stemming, capo, bas, tempo, maatsoort,
  toonsoort, piano naast gitaar). Gebouwd in `src/lib/notation/gp.ts`: lezen zet het model van alphaTab om naar
  dezelfde parts als MusicXML (alphaTab telt snaar 1 als de laagste; tab alleen als de balk hem toont, want Guitar Pro
  geeft elke balk een stemming), schrijven gaat via ons MusicXML (alphaTab leest het, notenbalk plus TAB-balk wordt
  één gitaarbalk, `Gp7Exporter`). Drums: zie Drums. De vermelding "alphaTab.net" geldt voor
  partituren die alphaTab tekent; wij gebruiken alleen de lezer en schrijver.

## Stappen

1. Dit plan.
2. Notatie-editor (gebouwd, zie CLAUDE.md): tonen (spelling, sleutels, voortekening, maatsoort, ritmes, rusten, bogen, waardestrepen,
   triolen), noten zetten, verslepen (tijd en toonhoogte op de ladder), weghalen, enharmonisch per noot; playhead.
   Weergave-instellingen per spoor. Tests: `verify-notation.ts`, headless `score.mjs`.
3. Tab (gebouwd, zie CLAUDE.md): snaar en fret per noot, kiezen en aanpassen, stemming en capo. Tests: `verify-tab.ts`,
   headless `tab.mjs`.
4. MusicXML heen en terug (gebouwd); Guitar Pro via alphaTab (gebouwd).
5. Ritme onder de tab bij Tab only (gebouwd). Tests: `verify-tab.ts`, headless `tab.mjs`.
6. Twee stemmen per balk (gebouwd). Tests: `verify-notation.ts`, `verify-musicxml.ts`, `verify-gp.ts`, headless `voices.mjs`.
7. Dynamiek, articulaties en liedtekst (gebouwd). Tests: `verify-dynamics.ts`, `verify-lyrics.ts`, `verify-musicxml.ts`,
   `verify-gp.ts`, headless `dynamics.mjs` en `lyrics.mjs`.
8. Afdrukken en PDF (gebouwd). Tests: `verify-pages.ts`, headless `print.mjs`.
9. Drums uit Guitar Pro en MusicXML (percussiebalk, GM-map) en drumnotatie in de editor (gebouwd). Tests:
   `verify-drumscore.ts`, `verify-musicxml.ts`, `verify-gp.ts`, headless `drumscore.mjs`.
10. Waarschuwingsvoortekens en schuine strepen (gebouwd). Tests: `verify-cautionary.ts`, `verify-musicxml.ts`,
    `verify-gp.ts`, headless `cautionary.mjs`.
