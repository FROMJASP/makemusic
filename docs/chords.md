# Toonsoort in de piano roll en akkoorden herkennen

Stand: 4-12-2026. Zoals "Scale" in de piano roll van Bitwig 6 en Chord ID in Logic 12.

## Op de toonsoort (piano roll)

- Knop in de balk van de piano roll (trapje plus de toonsoort, bv. `C` of `Em`), aan of uit.
  Bewaard in het project (`StudioState.midiKeySnap`, alleen gezet als hij aan staat).
- De toonsoort komt uit de delen van het stuk (`sectionKey`, de Key-liniaal): elk stuk van het
  blok heeft zijn eigen toonsoort (`keySegments` in `src/lib/keySnap.ts`), ook met maatsoortwisselingen
  (inhoud in kwartnoten, `noteBar`).
- Aan: rijen van de toonsoort licht (de grondtoon iets meer), per stuk van het blok (`.prscale`, een
  CSS-tegel van twaalf rijen); de toetsen van de toonsoort gemarkeerd; noten erbuiten gedimd (`.oos`).
- Klikken zet een noot op de ladder (buiten de ladder: de kant van de rij waar je klikt). Slepen: de
  gegrepen noot gaat naar een laddertoon en de rest schuift evenveel laddertonen mee (een drieklank
  blijft diatonisch: C E G twee stappen omhoog is E G B). Pijltjes per laddertoon, Shift een octaaf.
  Q kwantiseert ook de toonhoogte (`fitToKey`). Alt is vrij.
- Een noot buiten een majeur- of natuurlijke mineurladder ligt altijd midden in een hele toon; zonder
  richting gaat hij omlaag (`snapPitch`).
- Rekenwerk in `verify:theory` (`scripts/verify-keysnap.ts`), de waarden met de hand uitgeschreven.
  Headless: `.qa-out/site/keysnap.mjs` (ook los zwevend in het Mix-venster).

## Akkoorden herkennen (Detect chords)

- Rechtsklik op een spoorkop, een region of een strook in het Mix-venster: regel **Detect chords**
  met **Per bar** en **Per beat**. Commando `detectChords` (Track-menu, geen standaardtoets; ook uit
  een los venster). Bereik: de gekozen regions, anders de tijdselectie, anders alles op het spoor.
- Het geluid wordt droog uitgerekend (`renderStem`, 22,05 kHz), het zware deel (`chromaParts`) draait
  in een worker (`chordWorker.ts`, de functie als tekst in een blob, zodat elke build hem meeneemt), het
  beslissen (Viterbi) daarna in de hoofdthread (licht).
- Per tel: wissels binnen een maat staan in `Bar.beats` (`at` in kwartnoten), `Bar.chord` blijft het
  akkoord op tel 1. Een akkoord typen in de liniaal haalt de wissels van die maat weg.
- Bestaande akkoorden die anders worden: eerst `askConfirm` (rood Replace). Niets herkend (stil) laat
  staan wat er stond. Alles in één undo-stap.

### Hoe

1. Naar ~11 kHz (127 tikken Blackman-sinc, grens 3,5 kHz), FFT 4096 met Hann, stap 1024.
2. Elke bin op een halve toon (driehoek van een halve toon breed: constant-Q-achtig), MIDI 36 tot 88.
3. Boventonen 3, 5 en 7 deels weg (0,8 / 0,6 / 0,5 van de toon eronder; octaven tellen niet: zelfde
   pitch class, en wat een octaaf hoger klinkt haalt zijn eigen boventonen weg).
4. Log-compressie per frame, per pitch class het maximum over de octaven (hoog telt minder), plus de
   laagste duidelijke toon als bas.
5. Per stuk het gemiddelde, cosinus met de sjablonen majeur, mineur, 7, maj7, m7, sus4, sus2 en dim
   (vierklank -0,05), bonus voor akkoorden helemaal in de toonsoort van dat stuk en voor de grondtoon
   in de bas. Stil (meer dan de helft van de frames 30 dB onder het luidste) is geen akkoord.
6. Viterbi: blijven 0,6 (per tel 0,8), wisselen gelijk verdeeld.
7. De naam volgt de spelling van de toonsoort (`scaleNoteName`) en moet door `parseChord` als
   hetzelfde akkoord teruggelezen worden, anders leeg.

### Gemeten (scripts/verify-chords.ts, draait in verify:theory)

Testopnames die het script zelf uitrekent: additief (harmonischen 1/h) en de pluk-synth van
`pluckSynth.ts` (een aanslag per tel, snaren 12 ms na elkaar). De akkoorden staan met de hand in het
script. Goed = precies dezelfde naam.

| Reeks | Goed |
|---|---|
| additief, C majeur (alle soorten), per maat | 16/16 |
| additief, Eb majeur, per maat | 12/12 |
| additief, E mineur met B7, per tel | 32/32 |
| additief, A majeur dan F majeur, per maat | 16/16 |
| additief, wissels tot 60 ms naast de maat | 16/16 |
| pluk, C majeur, per maat | 16/16 |
| pluk, Eb majeur, per maat | 12/12 |
| pluk, E mineur, per tel | 32/32 |
| pluk, A majeur dan F majeur, per maat | 14/16 (D als F#m, Dm als F) |
| **gemiddeld** | **98,6%** |

Controlereeks waarop niet is afgestemd (G majeur en D mineur, 100 bpm, zachtere klank, andere ligging):

| Reeks | Goed |
|---|---|
| zacht, G majeur, per maat | 16/16 |
| zacht, D mineur, per maat | 12/12 |
| pluk, G majeur, per maat | 14/16 (Em7 als G, Am7 als C) |
| pluk, D mineur, per maat | 12/12 |
| **gemiddeld** | **96,9%** |

Grenzen: een maat met twee akkoorden geeft per maat een mengsel (half G, half C wordt Gsus4: kies
dan Per beat). Een m7 zonder duidelijke grondtoon in de bas lijkt op de majeur-drieklank erboven (Em7
is G met een E eronder). Echte opnames met zang en drums zijn niet gemeten; zang en een drumstel
maken het chroma rommeliger, dus herken bij voorkeur op een spoor met gitaar, piano of bas.
Headless: `.qa-out/site/chordid.mjs` (importeren, per maat, undo/redo, Cancel en Replace, per tel,
regionmenu, Mix-venster).
