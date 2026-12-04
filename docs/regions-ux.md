# Onderzoek: regions tonen en audio bewerken in de tijdlijn

Stand: 3-12-2026. Jasper: "onderzoek doen naar hoe de daws hun regions tonen qua ontwerp en hoe je in
arrange audio kan knippen en bewerken. Ook voornamelijk voor de UI en UX oplossingen die ze hier bedenken."
Bekeken: Pro Tools, Logic, Ableton, Cubase, Studio One (Fender Studio Pro), REAPER, Bitwig. Hoort voor de
piano roll (`docs/pianoroll.md`), omdat MIDI-blokken dezelfde regels moeten volgen.

## Wat wij nu hebben

`LaneCanvas.tsx` tekent een region als: afgeronde rechthoek, naambalk van 12 px in de spoorkleur
(geselecteerd donker met de kleur als tekst), golfvorm in dB eronder, fades als rechte witte lijn met de
stilte donker, een volumelijn (één waarde voor de hele region) met het getal als hij niet op 0 dB staat,
transiënten en stretchmarkers. Bewerken: Smart Tool met zones (`zoneAt`: fades in de hoeken, volume
midden boven, selecteren boven, verplaatsen onder, bijsnijden aan de randen), Mod+E knippen, Mod+F
crossfade, Mod+D dupliceren, tijdselectie over sporen, meer stukken tegelijk, clips hernoemen, freeze,
bewerken als AudioSuite (normaliseren e.d. als nieuwe take), time-stretch.

## Hoe zij een region tonen

| | Kop | Golfvorm | Fades | Volume op de region | Bijzonder |
|---|---|---|---|---|---|
| **Pro Tools** | naam onderin of bovenin (instelbaar), kleur per spoor of per clip | gelijkgericht of normaal, eigen zoom alleen voor beeld | eigen vakje met de vorm getekend, crossfade als X | **clip gain-lijn met punten** (-144 tot +36 dB), getal links onder | kleine iconen in de clip: gain, effecten, elastic |
| **Logic** | kop met naam, kleur per region | wordt groter met de region-gain | curve te buigen (slepen in het midden van de fade) | gain in de inspector, lijn sinds 11 | lusje rechtsboven: slepen herhaalt de region, inkepingen per herhaling |
| **Ableton** | titelbalk in de clipkleur, geselecteerd omgekeerd | eenvoudig, zonder dB-stand | grepen verschijnen pas bij aanwijzen in de hoeken; 4 ms vanzelf | gain in de clipweergave | rust: bijna geen lijnen of getallen tot je aanwijst |
| **Studio One** | naam in de event, kleur per event | normaal | grepen boven in de hoeken, curve met een middengreep | **event-envelope** met punten, vak in het midden om alles te verschuiven | Event FX: effecten op één event |
| **REAPER** | naam in de item, alles instelbaar per thema | normaal of gelijkgericht, kleur per take | vorm kiezen met het wiel boven een fade | take-envelopes (volume, pan, toonhoogte) | overlappende items tonen zich in halve hoogte onder elkaar |
| **Bitwig** | kop in de clipkleur | normaal | grepen in de hoeken | gain, pan en toonhoogte **per audio-event** in de inspector | een clip kan meerdere audio-events bevatten |
| **Cubase** | naam, kleur per event | normaal | grepen, curve-editor bij dubbelklik | volume-greep midden boven, envelope met potlood | infolijn boven de tijdlijn met de waarden, direct te typen |

Wat steeds terugkomt:

1. **Rust tot je aanwijst.** Grepen voor fades, gain en lus verschijnen pas onder de muis (Ableton, Studio
   One, Bitwig). Getallen staan er alleen als ze afwijken.
2. **Een gain-lijn met punten** in de region, niet één waarde (Pro Tools, Studio One, REAPER, Cubase).
3. **Fadevormen**: minstens lineair, exponentieel, logaritmisch, S-curve; te buigen met slepen of het wiel.
4. **Kleur per region** naast kleur per spoor (allemaal).
5. **Wat buiten de rand valt** zie je gedimd tijdens bijsnijden (Studio One, Bitwig, Logic): je ziet waar het
   geluid nog doorloopt.
6. **Een label tijdens slepen** met plek, lengte en verschuiving (Logic help tags, Cubase, Pro Tools), en een
   lijn over alle sporen op het rasterpunt.

## Hoe zij knippen en bewerken

| Oplossing | Wie | Hoe |
|---|---|---|
| Smart Tool met zones | Pro Tools, Logic, Studio One, Cubase | boven selecteren, onder verplaatsen, hoeken fades, randen bijsnijden (hebben we) |
| **Bewerkstanden** | Pro Tools (Shuffle, Slip, Spot, Grid), REAPER (ripple per spoor of alles), Cubase | Shuffle/ripple: weghalen of bijsnijden trekt wat erachter ligt mee. Spot: een getal intypen. Grid relatief of absoluut |
| **Inhoud schuiven in de region** (slip) | Logic, Ableton, REAPER, Pro Tools | Alt+Mod slepen verschuift het geluid binnen dezelfde randen |
| Knippen op de cursor of op de randen van een selectie | allemaal | Mod+E / B / S (hebben we) |
| **Razor edits** | REAPER | gebieden over meerdere sporen, met gaten, los van de tijdselectie; knippen, kopiëren en verplaatsen werkt op alleen dat gebied |
| **Bijsnijden tot de selectie of de cursor** | Pro Tools (Mod+T, A en S), Logic | één toets |
| **Samenvoegen** | Pro Tools Heal, Logic Join, Ableton Consolidate (Mod+J) | stukken naast elkaar weer één region, of een nieuw bestand |
| **Stilte strippen / knippen op transiënten** | Logic, Pro Tools, REAPER Dynamic Split | drempel, minimum lengte, marge ervoor en erna, met voorbeeld |
| **Tab to transient**, snappen op nuldoorgang | Pro Tools, REAPER, Logic | de cursor springt naar de volgende aanzet; knippen klikt niet |
| **Nudge** | Pro Tools, Logic | een vaste stap per toets (ms, frames, ticks), ook voor de inhoud of de rand |
| **Bewerkgroepen** | Pro Tools, Logic, Cubase, Studio One | knip of verschuif op één spoor en alle sporen in de groep doen mee (drums met tien mics, orkest) |
| Automatische crossfade bij overlap | REAPER, Ableton (4 ms), Logic | slepen over een andere region maakt meteen een fade |
| Fades op veel regions tegelijk | Pro Tools (Mod+F dialoog), Logic | één keer instellen voor de hele selectie |
| Tijd invoegen of weghalen in het hele stuk | Pro Tools, Logic, Studio One (arranger), Cubase | alles erachter schuift mee, ook tempo en markers |
| Effecten op één region | Studio One Event FX, Pro Tools clip effects | EQ of compressor alleen op dit stuk, vóór het spoor |
| Transpose en snelheid per region | Logic, Ableton, Bitwig | in de inspector |
| Muis per handeling instelbaar | REAPER (mouse modifiers) | elke combinatie van zone, toets en klik kies je zelf |
| Scrubben en een luistergereedschap | Pro Tools, Logic, Studio One | slepen speelt af onder de muis |

## Voorstel voor OhMyDAW

Op volgorde; elk punt bewaard in het project, met undo, in de sneltoetsen-templates en (rekenwerk) in
`verify:theory`.

1. **Rustig tekenen**: grepen voor fades en volume pas bij aanwijzen; gedimd geluid buiten de rand tijdens
   bijsnijden; label met plek en lengte tijdens slepen; snaplijn over alle sporen; kleur per region
   (`Region.color`); gedempte en vergrendelde regions met een eigen uiterlijk.
2. **Fadevormen en crossfades**: vorm per fade (lineair, exponentieel, logaritmisch, S), buigen door te slepen
   in de fade of met het wiel, crossfade gelijk vermogen of gelijke versterking, automatische crossfade bij
   overlap (aan/uit), fades op alle geselecteerde regions. Ook in de motor (`arrange.rs`) en de export,
   `verify:parity` erbij.
3. **Gain-lijn met punten** in de region (zoals clip gain), vóór de inserts, ook in motor en export. Gebouwd 0.94.0 (`clipGain.ts`).
4. **Slip, nudge en Spot**: inhoud schuiven met Alt+Mod, nudge-stap per toets, een veld om plek en lengte te
   typen (in de inspector, zoals de infolijn van Cubase). Slip slepen op drumblokken sinds 0.134.0 (`clipSlip.ts`: het
   patroon loopt rond binnen zijn lengte); MIDI-blokken hadden het al (MidiClip.tsx, de piano-roll-sessie).
   Spot-weergave sinds 0.135.0 (`spotView.ts`): Bars, Time of TC bovenin Spot; start, eind en lengte staan dan als
   maat.tel.tick, m:ss.mmm of uu:mm:ss:ff (framerate van het project of de video, zonder drop frame, de omkering van wat
   typen leest), per project bewaard (`StudioState.spotView`). Gebouwd 0.96.0 (`nudge.ts`, `SpotPanel.tsx`).
5. **Bewerkstanden**: Slip (zoals nu), Shuffle/ripple (per spoor of alle sporen), Grid relatief; een knop in de
   gereedschapsbalk. Sinds 0.137.0 schuiven markeringen mee (`rippleMarksShift`, `rippleMarksClose` in timeEdit.ts):
   Shuffle op een spoor neemt de automation van dat spoor mee; Shuffle op alle sporen ook de master-automation, tempo,
   notities met een plek, video en lus, en delen en maatsoorten als het stuk tijd uit hele maten bestaat. Gebouwd 0.98.0 (`editMode.ts`, knop naast het raster).
6. **Bewerkgroepen**: een groep (we hebben ze al als bus) kan ook "samen bewerken": knippen, verschuiven,
   bijsnijden, fades en quantize gaan op alle leden tegelijk, fasevast. Fades sinds 0.128.0 (`fadeFor`): een fade slepen
   op een lid zet hem ook op de andere leden, op dezelfde plek in de tijd (een fade-in eindigt waar die van het gesleepte
   lid eindigt, een fade-out begint waar die begint), ook zonder het lid eerst aan te klikken; één undo-stap. Gebouwd 0.100.0 (`editGroups.ts`, "Edit together"
   op de groepskop); fades nog niet.
7. **Samenvoegen** (heal als het naadloos is, anders consolideren tot een nieuw bestand), **bijsnijden tot
   selectie of cursor**, **stilte strippen**, **tab to transient** en **snappen op nuldoorgang**. Transiënten
   hebben we al (`src/lib/transients.ts`). Gebouwd 0.104.0 (`joinTrim.ts`: heal of consolideren, Join voor MIDI,
   bijsnijden tot selectie en cursor, tab to transient); geen nuldoorgang (randen van 4 ms), stilte strippen zat al in PROCESS.
8. **Tijd invoegen en weghalen** over het hele stuk, met tempo, markers en automation mee. Gebouwd 0.108.0
   (`timeEdit.ts`): altijd hele maten, omdat delen (markers), akkoorden en maatsoorten in hele maten liggen; een half
   maatje invoegen zou die uit de pas laten lopen. Regions, MIDI- en drumblokken, automation, tempo (ook ramps),
   maatsoort, delen, notities met een plek, video en lus schuiven mee, in één undo-stap. Wat de bewerkstand Shuffle
   (stap 5) nog liet liggen (markers, tempo, automation) doe je hiermee over het hele stuk.
9. Later: razor-gebieden zoals REAPER, effecten per region, transpose per region, muis per handeling instelbaar
   (past bij de sneltoetsen-templates), scrubben.
   **Volgorde** (4-12-2026, anders dan de opdracht): eerst **transpose per region** (9a), want het meeste bestond al
   (`Region.pitch`, de motor, Transpose in het regionmenu) en alleen het veld in Spot, de toetsen en MIDI-blokken
   ontbraken. Dan **razor-gebieden** (9b, alleen scherm en data), dan **muis per handeling** (9c: alleen scherm, en hij
   moet de zones en sleepacties kennen die er na razor zijn), dan **scrubben** (9d, de motor), en als laatste
   **effecten per region** (9e): de grootste, want motor, export, freeze en `verify:parity` moeten allemaal mee.
   - 9a gebouwd 0.110.0 (`transpose.ts`): Pitch in Spot (typen zoals het regionmenu: 3, -5, 0.5, 2 st 30 c), commando's
     `transposeUp`/`transposeDown` (halve toon) en `transposeOctUp`/`transposeOctDown` op de gekozen regions en
     MIDI-blokken. Een MIDI-blok heeft geen eigen transpositie (dat zou in `midi.ts` moeten, van de piano roll), dus
     daar schuiven de noten zelf, ook die van elke lusronde; een drumkit-spoor niet. Vergrendeld blijft staan.
   - 9b gebouwd 0.112.0 (`razor.ts`, `RazorLayer.tsx`): Alt+Shift slepen in de sporen maakt een gebied (verticaal over
     meer sporen, met Cmd/Ctrl erbij een extra gebied, op het raster). Delete wist alleen daarin (een gat, ook in Shuffle),
     Mod+E knipt op de randen, Mod+C kopieert, Mod+V plakt op de cursor met het bovenste spoor op het gekozen spoor, Mod+D
     dupliceert erachter en het gebied schuift mee. Een klik in de tijdlijn of Esc haalt de gebieden weg. Waarom Alt+Shift
     en niet rechts slepen zoals REAPER: op de Mac komt het contextmenu al bij het indrukken van de rechterknop.
     Sinds 0.127.0 (`razorMove`, `clearPoints`/`cropPoints`/`pastePoints`): een gewone sleep binnen een gebied versleept
     het met zijn inhoud, ook naar andere banen (met Cmd/Ctrl erbij een kopie, één undo-stap), en gebieden kunnen op
     automation-banen (`auto:<spoor>` met de lijn die de baan toont): wissen haalt de punten weg met de waarden op de
     randen erbij, kopiëren, plakken, dupliceren en verslepen nemen het stuk lijn mee; punten landen alleen op een
     automation-baan, stukken alleen op een spoor. Nog niet: bewaren in het project, de master-automation.
   - 9c gebouwd 0.116.0 (`mouseMods.ts`, `MouseMappings.tsx`): in het sneltoetsenvenster een sectie Mouse met per
     handeling de toetsen die je bij het slepen vasthoudt: los van het raster (Alt), inhoud schuiven (Alt+Cmd), uitrekken
     op de rand (Cmd), razor (Alt+Shift) en een extra razor-gebied (Cmd), plus een template per DAW (Logic, Ableton,
     REAPER; Pro Tools en Cubase zoals OhMyDAW). Per computer, net als de sneltoetsensets. Een handeling geldt als
     minstens die toetsen vastzitten; dezelfde toetsen als razor kleurt rood. Nog niet: klikken (alleen slepen), de
     MIDI-blokken (`MidiClip.tsx` is van de piano roll; daar blijft Alt los van het raster).
   - 9d gebouwd 0.118.0 (`scrub.ts`, `ScrubLayer.tsx`): slepen met Cmd+Shift (sinds 0.127.0; instelbaar onder Mouse; Pro Tools:
     Control) in een baan of op een liniaal laat horen wat onder de muis ligt. De motor speelt steeds een kort stukje
     (40 tot 120 ms, korter als je sneller sleept) vanaf de muis via `engine_play_range` met een eind, dus met effecten,
     plug-ins en automation; geen motorwijziging nodig. Alleen in stilstand en in de app (de browserstudio krijgt geen
     nieuwe geluidsfuncties). Snelheid en achteruit sinds 0.131.0 (`engine/src/scrub.rs`): de motor rekent bij het begin
     een stuk mix van 6 s voor tot 6 s na de muis vooruit (BounceJob, buiten de audiothread; een nieuw stuk zodra de muis
     binnen 1,5 s van de rand komt) en een leeskop in de uitgang volgt de muis met een veer: hoe verder weg, hoe sneller
     (tot 4x), achteruit als de muis terug gaat, lineair tussen de monsters, stil bij stilstand. In de callback alleen een
     ArcSwap-load en atomics, geen allocatie of slot. Oudere apps vallen terug op de stukjes.
   - 9e gebouwd 0.123.0 (`regionFx.ts`, `renderRegionFx` in offline.ts): REGION FX in het regionmenu zet een keten eigen
     effecten (EQ, compressor, galm, delay, limiter, de-esser, gate) op één region, met hetzelfde effectvenster als de
     inserts. Keuze: niet live in de motor maar zoals freeze. De motor rekent het hele bestand één keer door de keten
     (een los spoor met alleen die keten, de tap na de inserts) en `heardRegions` laat de region dan die take spelen,
     zolang de sleutel (bestand plus wat de keten doet) klopt. Zo klinken afspelen, motor, export en freeze per definitie
     gelijk, zonder `arrange.rs` of `bounce.ts` aan te raken, en kost het tijdens afspelen niets. Gevolg: na een wijziging
     klinkt de region een halve seconde droog tot hij opnieuw gerekend is, de galm stopt op het eind van het bestand, en
     in de browser (geen motor) klinkt hij droog. Geen plug-ins van anderen of ruisonderdrukking (die leert van een spoor).
     Oude gerekende takes ruimt Setup > Clean up op.

Hetzelfde geldt voor MIDI-blokken en drumblokken: fades vallen weg, de rest (kleur, slip, nudge, bewerkstanden,
groepen, tijd invoegen) moet daar precies zo werken.
