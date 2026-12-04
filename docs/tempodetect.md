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
6. Tel 1: de fase (0 tot tellen per maat) met de hardste aanslagen gemiddeld. Tellen per maat uit de maatsoort op de
   beginmaat van de region.
7. `adaptTempos` (Set tempo): per maat `60 * kwartnoten / (volgende maatstreep - deze)`; punten van vroeger binnen het
   stuk gaan weg, een punt erna blijft. Ligt de eerste maatstreep niet op een maat, dan krijgt de maat ervoor een tempo
   dat daar eindigt (de studio schuift de region zelf, dus dat gebeurt alleen bij los gebruik).
8. `followMarkers` (Follow): marker `[tel, eerste tel + i * 60 / bpm]`.

## Grenzen

- Eén maatsoort per region; een maatsoortwissel in de opname herkent hij niet.
- Rubato zonder duidelijke aanslagen (zang, pad) geeft geen of een slecht resultaat; dan de melding "No clear beat".
- Tel 1 is een gok op luidheid; klopt hij niet, dan de region een tel verschuiven en opnieuw.

## Testen

- `scripts/verify-tempodetect.ts` (in `verify:theory`): 100 tellen per minuut met een ontbrekende tel en tel 1 op de
  tweede, stilte erachter, versnellen van 0,65 naar 0,55 s, te weinig aanslagen, de kaart met maatstrepen op 3,1, 5,3 en
  7,3 s, bestaande wisselingen, maat 0, de markers. Alles met de hand uitgeschreven.
- `.qa-out/site/tempodetect.mjs`: nagebootste motor met 32 tellen op 100 in een project op 120; Set tempo geeft maat 1
  tot 7 op 100 en maat 8 weer 120 met de region op maat 0,975; Follow geeft 32 markers en tel 1 op maat 1; undo.
  `DEVLOG=1` maakt `public/devlog/tempo-detect.jpg`.
