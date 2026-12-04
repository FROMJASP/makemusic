# EQ met acht banden en spectrum

Stap 1 van de effectenlijst uit `docs/gaten.md` (4-12-2026, app 0.176.0). Zoals Pro-Q en de Channel EQ van Logic:
acht banden, elk een klok, lage of hoge plank, low of high cut (12 tot 48 dB per octaaf) of notch, met de curve en het
spectrum van het spoor in één grafiek.

## Parameters

Per band n (1 tot 8) zes getallen in `Effect.params`, daarna de uitgang (49 samen, `eqParamSpecs` in `src/lib/eq.ts`):

| Sleutel | Wat | Automation |
|---|---|---|
| `b<n>on` | 0 of 1 | nee |
| `b<n>type` | 0 klok, 1 lage plank, 2 hoge plank, 3 low cut, 4 high cut, 5 notch | nee |
| `b<n>freq` | 20 tot 20000 Hz | ja |
| `b<n>gain` | -24 tot 24 dB (alleen klok en planken) | ja |
| `b<n>q` | 0,1 tot 18, lineair (planken negeren hem, zoals Chromium) | nee |
| `b<n>slope` | 12, 24, 36 of 48 dB per octaaf (alleen cuts) | nee |
| `out` | -24 tot 24 dB | nee |

Standaard: band 1 een low cut op 30 Hz en band 8 een high cut op 18 kHz (allebei uit), band 2 een lage plank op 100 Hz,
band 3 tot 6 klokken op 250, 1000, 2500 en 6000 Hz, band 7 een hoge plank op 10 kHz. Alles op 0 dB: vlak.

## Hoe het rekent

Elke band is een of meer biquads met de formules van de BiquadFilterNode van Chromium (`engine/src/fx/biquad.rs`, nu ook
de notch). Een cut is een Butterworth-reeks: `slope / 12` trappen, trap i met Q = 1 / (2 cos((2i + 1) pi / 4m)); de Q
van de band is een factor op de laatste trap ten opzichte van 1/wortel 2, en met één trap gewoon de Q van de band.
Chromium neemt de Q van een hoog- of laagdoorlaat in dB, dus `cutResonanceDb` geeft 20 log10(Q). Op de kantelfrequentie
is een cut altijd -3,01 dB, elke orde (het product van de Q's is 1/wortel 2).

- **Browser en export** (`buildEffect` in `effects.ts`): een BiquadFilterNode per trap van de banden die aan staan, dan
  een GainNode voor `out`. Een andere vorm (aan/uit, soort, helling) is een andere keten (`eqShape` in `chainShape`).
- **Motor** (`engine/src/fx/eq.rs`): dezelfde trappen in dezelfde volgorde in vaste vakken (32 per kanaal, geen
  allocatie); een andere vorm begint met een lege toestand, net als een nieuwe keten in de browser.
- **Gelijk**: `verify:parity` variant `eq` (elk type, cuts van 12 tot 48 dB, notch, uitgang, lijnen op frequentie en
  gain, mono, stereo en master): -81,6 dB.

## Oude projecten

De EQ van voor 0.176.0 had vijf knoppen (`low`, `mid`, `midFreq`, `high`, `lowCut`). Openen zet hem om
(`upgradeEqSong` in `src/lib/eqUpgrade.ts`, aangeroepen in EditWindow naast `adoptDrumKind`), precies met dezelfde
klank: band 1 een low cut van 12 dB op `lowCut` met de oude resonantie van 1 dB (Q 10^(1/20)), band 2 een lage plank op
120 Hz, band 3 een klok op `midFreq` met Q 0,9, band 4 een hoge plank op 8 kHz, de rest uit. Ook in de andere A/B-stand,
de master en effecten per region. Lijnen en modulatoren krijgen de nieuwe sleutels (`low` wordt `b2gain`, `mid`
`b3gain`, `midFreq` `b3freq`, `high` `b4gain`, `lowCut` `b1freq`); de afdruk van een bevroren spoor wordt opnieuw
gerekend als hij bij de oude stand hoorde. Bewijs: de proefprojecten `effecten` en `automation` van `verify:parity`
houden een EQ van de oude soort en hun afdrukken (motor en export) zijn na het omzetten bit voor bit dezelfde als ervoor.
Alleen een modulator die onder de oude ondergrens van `midFreq` (200 Hz) kwam klinkt nu anders, want het bereik is nu
20 Hz tot 20 kHz (variant `mod`).

## Spectrum

De motor takt af wat je hoort (`engine/src/scope.rs`): een spoor na fader en pan, of de master na de masterketen, in een
vaste ring van atomics per vak (vier vakken, 16384 monsters per kanaal, statisch, geen slot en geen allocatie). Alleen bij
het live afspelen (`Player::scope_live`), niet bij een export. Commando `engine_scope(targets, frames)`: 0 uit, 1 de
master, 2 + i spoor i van het arrangement; antwoord de samplerate, dan per doel een teller en de monsters.

Het scherm (`src/lib/scope.ts`): wie meekijkt meldt zich met `watchScope(doel, cb)`; één lus vraagt ~30 keer per seconde
alle doelen tegelijk op. Een teller die niet veranderde is stilte (de kromme zakt weg). `src/lib/spectrum.ts` rekent een
FFT van 8192 met een Hann-venster (een sinus op volle sterkte is 0 dB), links plus rechts in vermogen (een spoor in het
midden met de pan-wet van de mixer is zijn eigen niveau) en een kromme op een log-as met 1/6 octaaf gladmaking.

## Het venster

`EqEditor.tsx` (in `FxWindow` als het effect een EQ is; stijl `eq.css`, teksten `src/i18n/eq.ts`). Een canvas, buiten
React om getekend: raster, spectrum (0 dBFS boven, -90 onder), de gekozen band gevuld, de hele curve, de punten in de
kleur van hun band. Slepen zet frequentie en gain (Shift fijn), het wiel de Q, dubbelklik op een lege plek zet de eerste
vrije band aan als klok, dubbelklik op een punt zet hem uit. Onder de grafiek per band: aan/uit, soort (een vormpje),
frequentie, gain, Q en voor een cut de helling; getallen slepen of dubbelklikken om te typen ("2.5k"). Lijnen op
frequentie en gain laten de punten meebewegen (`subscribe` uit autoLive) en slepen schrijft mee in Touch, Latch en Write.

## DAWproject

Elke band die aan staat gaat als `Band` mee (`highPass`/`lowPass` met `order` = helling / 6, `bell`, `lowShelf`,
`highShelf`, `notch`), `out` als `OutputGain`. Een generieke EQ van een andere DAW komt terug in b1 tot b8 op volgorde;
`Enabled` false is een band die uit staat; een soort die we niet kennen (allPass, bandPass) wordt overgeslagen.

## Testen

- `verify:theory` draait `scripts/verify-eq.ts`: met de hand uitgerekend (klok op zijn frequentie precies zijn gain, plank
  op zijn knik de helft, notch diep, Butterworth -3,01 dB op fc voor elke orde en een octaaf verder -12,3, -24,1 en
  -48,2 dB, resonantie, de uitgang, omzetten van band tot band en van een heel project).
- `cargo test -p ohmydaw-engine fx::` (de lijst volgt eq.ts, Butterworth-trappen, notch) en `scope::`.
- `verify:parity` varianten `eq`, `effecten`, `automation`, `mod`.
- `.qa-out/site/eq.mjs` (nagebootste motor die drie sinussen aftakt; `DEVLOG=1` maakt `public/devlog/eq.jpg`).
