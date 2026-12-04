# Comping per stuk

Stap 4 van de lijst na `docs/gaten.md` (4-12-2026, app 0.194.0). Zoals Quick Swipe Comping in Logic: over een takebaan
vegen zet dat stuk van de take in de comp, los van maatgrenzen, met een korte crossfade op elke naad.

## Wat er al was

De takebanen (pijltje of "N takes" in de spoorkop) kozen per hele maat: slepen over maten legde een region uit die take
op het spoor (`place`), zonder fades. Meerdere comps per spoor (`src/lib/comps.ts`) en takes verbergen bestonden al en
blijven zoals ze waren.

## Gebruik

- **Vegen** over een take: het stuk volgt het raster (Grid); met Alt (de actie `free` uit Mouse, per DAW anders) vrij.
- **Klikken** zonder vegen: het hele stuk van de comp onder de muis wordt deze take (zonder comp: de maat).
- Op elke naad met een andere take een crossfade van 10 ms (`COMP_XFADE`) in de vorm van de laatst gekozen crossfade
  (`StudioState.xfadeKind`, standaard gelijk vermogen). Een stuk dat naadloos aansluit op hetzelfde stuk van dezelfde take
  wordt er één region mee, dus terugvegen geeft weer één region zonder fades.
- Wat uit een take klinkt licht op zijn baan op, per stuk; tijdens het vegen het geveegde stuk.
- Elke veeg is één undo-stap ("Comp").

## Hoe

`src/lib/compSwipe.ts`, zonder React:

1. Crossfades waarvan de naad binnen het nieuwe stuk ligt gaan eerst terug naar een naad zonder overlap
   (`crossfade(..., 0)`), anders bleven er snippers van 5 ms over.
2. `place` legt het stuk erin en snijdt bij wat eronder lag.
3. Links en rechts: hetzelfde bestand naadloos aansluitend (zelfde take, offset, volume, toon, niet elastisch, geen
   lijn of effecten) smelt samen.
4. Op een naad met een andere region: `crossfade` (de linker loopt door, de rechter begint eerder, elk de helft; wat de
   ene kant niet kan, aan het begin van een bestand bijvoorbeeld, neemt de andere over). Een gat krijgt niets.

`clickSpan` geeft het stuk voor een klik, `litSpans` wat oplicht. `pick` in EditWindow rekent de offset in het bestand
zoals vroeger (de maat van de opname, of de tempokaart).

## Testen

- `scripts/verify-compswipe.ts` (in `verify:theory`), met de hand uitgerekend op 120 tellen per minuut: een stuk in het
  midden met twee crossfades, hetzelfde stuk terug (de oude region), aansluiten op hetzelfde stuk, lege comp, een gat,
  het begin van een bestand, klikken, oplichten.
- `.qa-out/site/comping.mjs`: twee opnames op één spoor, vegen op het raster, Alt-vegen vrij, een klik, terugvegen,
  undo, met de verwachte regions tot op de microseconde. `DEVLOG=1` maakt `public/devlog/comping.jpg`.
