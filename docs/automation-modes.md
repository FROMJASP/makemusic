# Automation: Trim, Off en plug-ins van anderen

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

## Plug-ins van anderen

Stap 4b (app 0.186.0). De parameters van een plug-in (CLAP, VST3, AU) zijn lijnen zoals die van de eigen effecten:
sleutel `fx:<insert-id>:<parameter-id>`, het id als getal, waarden altijd genormaliseerd 0..1 (wat de host ook krijgt).

- **Welke parameters**: de host meldt ze (`Command::Params`, `engine_plugin_params`). CLAP: niet verborgen, niet
  alleen-lezen, automatiseerbaar, naam "module/naam". VST3: `kCanAutomate`, niet verborgen of alleen-lezen. AU:
  leesbaar en schrijfbaar. Het scherm vraagt ze één keer per geladen insert (`src/lib/pluginParams.ts`); `paramsOf` toont
  ze in de baankeuze als "Plug-in: naam". Een lijn van een plug-in die nog niets meldde blijft kiesbaar als "Param n".
- **Afspelen**: `insertSpecs` stuurt de lijnen als `auto` per parameter-id. De motor (`FxPlan.pcurves`, hooguit
  `MAX_PARAMS` 64 per insert) schrijft per buffer de waarden in het gedeelde geheugen (`shm.rs` VERSION 9,
  `set_params`/`take_params`); de host zet ze aan het begin van de buffer: CLAP `ParamValueEvent` (in de eigen waarde,
  `min + v * (max - min)`), VST3 `inputParameterChanges` (en daarna `setParamNormalized` op de controller, zodat het
  venster meebeweegt), AU `AudioUnitSetParameter`.
- **Aanraken en opnemen**: de host meldt gebaren uit het venster (CLAP `ParamGestureBegin/End` en `ParamValue`, VST3
  `beginEdit`/`performEdit`/`endEdit`, AU via een `AUEventListener`). Een beweging telt alleen tussen begin en eind,
  anders zou onze eigen automation als aanraking terugkomen. Zolang de gebruiker vasthoudt slaat de host die parameter
  over (de hand wint). De bridge verzamelt ze, het scherm vraagt `engine_plugin_touches` 25 keer per seconde en geeft
  ze als `touchStart`/`touchMove`/`touchEnd` aan autoLive: Touch, Latch, Write en Trim werken dus zoals bij een eigen knop.
- **Stilstand**: plug-ins rekenen dan niet; een CLAP-gebaar komt via `flush` (de host wekt daarvoor zijn audiothread).

Grenzen: een plug-in die geen gebaren meldt kan niet met Touch of Latch opnemen (punten zetten in de baan kan wel).

**Instrument-plug-ins** (app 0.191.0): de parameters van een instrument-plug-in zijn lijnen `fx:inst:<parameter-id>` op
zijn spoor (`INST_FX` in automation.ts). In de motor en in de cache van `pluginParams.ts` heet de plug-in `inst:<spoor>`
(het eerste vak van de keten), dus het scherm vraagt zijn parameters zoals bij een insert. `paramsOf(..., instId)` zet ze
vóór de inserts in de baankeuze ("Surge XT: Cutoff"); `instAuto` (nativeSpec.ts) stuurt ze als `auto` van het instrument
mee (`InstrumentSpec::Plugin.auto`, een oudere spec zonder het veld blijft leeg); de motor geeft ze aan de kop van de keten,
dus afspelen, export en freeze (`fxLanes` in de afdruk) gaan vanzelf mee. Aanrakingen met id `inst:<spoor>` gaan naar die
lijn op dat spoor.

Proef met echte plug-ins: `cargo run -p ohmydaw-plugins --example params -- surge` (ook `-- AU`, `-- effects`),
`--example au_gesture`, `cargo test -p ohmydaw-plugins --lib shm`.

## Testen

- `scripts/verify-autotrim.ts` (in `verify:theory`): `trimPoints`, `shiftPoints`, de schrijver in Trim (vasthouden,
  loslaten, stilstand, sprong) en `autoOff`, met de hand uitgerekend.
- `.qa-out/site/autotrim.mjs` (`DEVLOG=1` maakt `public/devlog/autotrim.jpg`).
- `scripts/verify-pluginauto.ts` (in `verify:theory`): welke lijnen een plug-in-insert kan hebben en wat de motor krijgt.
- `.qa-out/site/pluginauto.mjs` (nagebootste app; `DEVLOG=1` maakt `public/devlog/pluginauto.jpg`).
- `.qa-out/site/instauto.mjs`: hetzelfde voor een instrument-plug-in (`DEVLOG=1` maakt `public/devlog/instauto.jpg`);
  `cargo test -p ohmydaw-engine instrument_plugin_krijgt_lijnen`.
