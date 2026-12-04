# Tempo uit audio

Stap 3 van de lijst na `docs/gaten.md` (4-12-2026, app 0.193.0). Zoals Smart Tempo in Logic en Beat Detective in Pro
Tools: uit de aanslagen van een opname het tempo, de tellen en de eerste maatstreep halen, en dan óf het project naar
de opname zetten, óf de opname naar het project.

## Gebruik

Rechtsklik op een region, blok ELASTIC, rij **Detect tempo**:

- **Set tempo**: de tempokaart volgt de opname. Elke maat krijgt het tempo tot de volgende maatstreep in de opname;
  na de opname geldt weer het oude tempo. De region wordt gewoon (niet elastisch) en schuift zo dat tel 1 precies op
  een hele maat valt (nooit voor maat 0). Andere regions blijven op hun maten.
- **Follow**: de region volgt het tempo van het project. Hij wordt elastisch met het gemeten tempo en een warp-marker op
  elke tel (zie `docs/quantize.md`), zodat een opname die versnelt of vertraagt strak op het raster komt. Tel 1 komt op
  de dichtstbijzijnde maatstreep (de region schuift daarvoor hooguit een halve maat).

Elke keuze is één undo-stap ("Detect tempo"). Een melding zegt het tempo en hoeveel maten het werden. Alleen in de app
(de aanslagen komen uit de motor); in de browser de melding van Quantize audio.

## Hoe

Alles in `src/lib/tempoDetect.ts`, zonder React:

1. Aanslagen uit `engine_take_transients` (`engine/src/transients.rs`), gefilterd met de drempel van Quantize audio bij
   gevoeligheid 70 (`minStrength`).
2. `envelope`: 100 frames per seconde, elke aanslag met zijn sterkte als smalle Gauss-bult (sigma 1,5 frame).
3. `estimateTempo`: autocorrelatie tussen 60 en 200 tellen per minuut, gewogen met een log-normale voorkeur rond 120
   (een octaaf breed, zoals Ellis 2007), en een parabool door de buren voor een tempo tussen de frames.
4. `trackBeats`: dynamisch programmeren (Ellis): een tel op een aanslag levert op, een afstand anders dan de periode kost
   `100 * log(afstand / periode)^2`.
5. Elke tel gaat naar de dichtstbijzijnde aanslag binnen een vijfde tel (`SNAP_PART`), elke aanslag hooguit één keer.
   Tellen zonder aanslag komen gelijk verdeeld tussen de buren; tellen in de stilte voor de eerste en na de laatste
   aanslag vallen weg.
6. Tel 1: de fase (0 tot tellen per maat) met de hardste aanslagen gemiddeld. Tellen per maat (app 0.202.0):
   - wisselt de maatsoortkaart binnen de region, dan volgen de maatstrepen de kaart maat voor maat (`downbeatsFor`
     met `quartersIn` van elke maat): meer maatsoorten in één region;
   - anders raadt `guessMeter` de maatsoort uit de accenten: voor 2 tot 7 tellen per maat (minstens twee hele maten)
     het verschil tussen de hardste fase en de rest gemiddeld (`meterContrast`). Een andere maatsoort dan die van het
     project wint alleen als zijn verschil 15% groter is (`GUESS_MARGIN`) en minstens 5% van de gemiddelde sterkte
     (`GUESS_FLOOR`). Set tempo zet de geraden maatsoort (n/4) in de kaart voor de maten van de region (`meterSpan`:
     punten daartussen weg, daarna weer wat er stond); Follow laat de kaart staan en gebruikt alleen tel 1.
7. `adaptTempos` (Set tempo): per maat `60 * kwartnoten / (volgende maatstreep - deze)`; punten van vroeger binnen het
   stuk gaan weg, een punt erna blijft. Ligt de eerste maatstreep niet op een maat, dan krijgt de maat ervoor een tempo
   dat daar eindigt (de studio schuift de region zelf, dus dat gebeurt alleen bij los gebruik).
8. `followMarkers` (Follow): marker `[tel, eerste tel + i * 60 / bpm]`.

## Grenzen

- Raden geeft één maatsoort per region; een wissel midden in de opname komt alleen uit de kaart (zet hem eerst daar).
- Geraden is altijd n/4: of iets 6/8 of 3/4 is, hoor je niet aan de aanslagen alleen.
- Rubato zonder duidelijke aanslagen (zang, pad) geeft geen of een slecht resultaat; dan de melding "No clear beat".
- Tel 1 is een gok op luidheid; klopt hij niet, dan de region een tel verschuiven en opnieuw.

## Testen

- `scripts/verify-tempodetect.ts` (in `verify:theory`): 100 tellen per minuut met een ontbrekende tel en tel 1 op de
  tweede, stilte erachter, versnellen van 0,65 naar 0,55 s, te weinig aanslagen, de kaart met maatstrepen op 3,1, 5,3 en
  7,3 s, bestaande wisselingen, maat 0, de markers. Alles met de hand uitgeschreven.
- `.qa-out/site/tempodetect.mjs`: nagebootste motor met 32 tellen op 100 in een project op 120; Set tempo geeft maat 1
  tot 7 op 100 en maat 8 weer 120 met de region op maat 0,975; Follow geeft 32 markers en tel 1 op maat 1; undo.
  `DEVLOG=1` maakt `public/devlog/tempo-detect.jpg`.
- Maatsoorten: `verify-tempodetect.ts` raadt 3, 4 en 2 uit accenten, laat het project staan zonder of met een te zwak
  accent, maatstrepen met 4 dan 3 tellen, een kaart met 4/4 en 3/4 die op 120 blijft, en `meterSpan`.
  `.qa-out/site/tempometer.mjs`: een wals op 100 in een 4/4-project op 120 geeft 3/4 van maat 1 tot 10, maat 1 tot 9 op
  100 en de melding "in 3/4"; Follow laat de maatsoort staan. `DEVLOG=1` maakt `public/devlog/tempo-meter.jpg`.
