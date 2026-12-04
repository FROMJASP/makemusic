# Automation: Trim en Off

Lijst uit `docs/gaten.md` stap 4a (4-12-2026). Naast Read, Touch, Latch en Write (`docs` in CLAUDE.md onder
Automation) twee standen zoals in Pro Tools.

## Trim

Trim schrijft geen nieuwe waarde maar een verschil bovenop de lijn die er al is. Aanraken begint bij verschil nul;
wat je de knop verzet telt op bij elk punt van de lijn, begrensd op het bereik van de parameter.

- **Tijdens afspelen**: zoals Touch. Zolang je vasthoudt wordt de lijn onder je hand het oude punt plus het verschil
  (`trimPoints` in `src/lib/automation.ts`: de vorm binnen het stuk blijft, er komt een punt aan begin en eind);
  loslaten glijdt in `GLIDE_S` terug naar de oude lijn.
- **Stilstaand**: de hele lijn schuift met het verschil (`shiftPoints`), in één undo-stap.
- Zonder lijn doet Trim niets: de knop zet dan gewoon de waarde (zoals Read).
- Volume rekent in dB, dus Trim op volume is een gelijke verschuiving in dB; pan en effectparameters lineair.

Scherm: de modusknop is paars met "Trim".

## Off

Off laat de lijn in het project staan maar niemand leest hem: geen geluid (`autoOff` in `src/lib/modulators.ts`, eerst
in `withModulators`, dus motor, export, stems en freeze volgen vanzelf) en de knoppen volgen hem niet
(`setLiveLanes` krijgt hem niet, `consumes` in autoLive geeft false). De fader zet dan weer het spoorvolume.
Terug op Read en de lijn klinkt weer. Geldt per spoor (`TrackSpec.autoMode`) en voor de master (`mix.masterAutoMode`).

Scherm: grijs en doorgestreept.

De browser-mixer kent Off niet (de browserstudio krijgt geen nieuwe geluidsfuncties); in de app gaat alles via de motor.

## Testen

- `scripts/verify-autotrim.ts` (in `verify:theory`): `trimPoints`, `shiftPoints`, de schrijver in Trim (vasthouden,
  loslaten, stilstand, sprong) en `autoOff`, met de hand uitgerekend.
- `.qa-out/site/autotrim.mjs` (`DEVLOG=1` maakt `public/devlog/autotrim.jpg`).
