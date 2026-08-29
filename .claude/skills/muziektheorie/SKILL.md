---
name: muziektheorie
description: Controleer muziektheorie in makemusic voordat je een wijziging aflevert. Gebruik deze skill zodra je iets aanraakt aan noten, toonsoorten, akkoorden, grepen, triads, CAGED, de hals of de trapanalyse, of zodra iemand meldt dat een noot, greep of positie niet klopt.
---

# Muziektheorie controleren

Deze app toont muzikale feiten. Een fout is hier niet lelijk maar verkeerd: wie
hem naspeelt op zijn gitaar hoort iets anders dan er staat. Daarom geldt hier
een strengere regel dan elders in de codebase.

## Altijd doen na een wijziging

```bash
pnpm verify:theory
```

Dat draait `scripts/verify-theory.ts`. Die vergelijkt de code met een met de
hand ingetypte waarheid: de complete hals in standaardstemming, de CAGED-ketens
van vier toonsoorten, de bekende open grepen, de triad-posities en een aantal
trapanalyses. Groen betekent niet "het compileert" maar "het klopt muzikaal".

Raak je iets nieuws aan, voeg dan eerst een controle toe met het juiste antwoord
dat je zelf hebt nagerekend, en pas daarna de code aan. Een test die je uit de
bestaande code afleidt bewijst niets.

## Vaste regels

1. **Noten worden nooit met de hand geplaatst.** Alles komt uit `TUNING` in
   `src/lib/caged.ts` plus het aantal frets. Zodra ergens een lijst notennamen
   in de code staat, is dat een bron van fouten.
2. **De hoge E staat bovenaan** in een halsdiagram, de lage E onderaan. Gebruik
   `stringRow()`; reken het niet ter plekke uit. Dit is één keer omgekeerd
   geweest, waardoor elke rij de noten van een andere snaar liet zien en de
   A-snaar F toonde op fret 6 in plaats van D#.
3. **Snaarnummers tellen zoals gitaristen tellen**: snaar 1 is de hoogste,
   snaar 6 de laagste. In arrays staat de lage E juist op index 0. Dat is
   verwarrend, dus converteer op één plek en nergens anders.
4. **Enharmonie volgt de toonsoort.** Eb majeur toont Eb, niet D#. Geef
   `noteName` altijd de toonsoort mee als je die hebt.
5. **Een greep is pas goed als de noten kloppen.** Controleer niet de vorm maar
   wat er klinkt: Bdim moet B, D en F geven, niet B, F en A.

## Handig om na te rekenen

- Open snaren als pitch class: E=4, A=9, D=2, G=7, B=11, E=4.
- De CAGED-keten loopt altijd C, A, G, E, D en herhaalt na twaalf frets. In C
  majeur staan de vormen op 0-3, 3-6, 5-8, 8-11 en 10-13.
- Een majeur-toonsoort heeft altijd de volgorde majeur, mineur, mineur, majeur,
  majeur, mineur, verminderd.
